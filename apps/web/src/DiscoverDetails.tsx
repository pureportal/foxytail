import { isDownloader } from "@foxytail/features";
import { useEffect, useMemo, useState } from "react";
import { audioLanguages, destinationLibraries, message } from "@foxytail/features";
import { metadata_search_providers, type Api } from "@foxytail/sdk";
import type {
  DecisionProfile,
  DiscoverDetails as Details,
  DiscoverItem,
  Identity,
  Integration,
  Library,
  ProviderOperation,
  RequestScope,
  RequestCreated,
} from "@foxytail/contracts";
import { DiscoverImageView } from "./DiscoverPoster";
import { DestinationPicker } from "./DestinationPicker";
import { Disclosure } from "./Disclosure";
import { Modal } from "./Modal";
import { readPlayerPreferences } from "./playerPreferences";

const audioOptions: readonly (readonly [string, string])[] = [
  ["", "Profile default"],
  ...audioLanguages.slice(0, 6),
];

const lastChoiceKey = "foxytail.request-choice";

type LastChoice = { audio?: string; libraries?: Record<string, string> };

function readLastChoice(): LastChoice {
  try {
    return JSON.parse(localStorage.getItem(lastChoiceKey) ?? "{}") as LastChoice;
  } catch {
    return {};
  }
}

function defaultAudio(saved: string | undefined) {
  const known = (value: string) => audioOptions.some(([option]) => option === value);
  if (saved !== undefined && known(saved)) return saved;
  const preferred =
    readPlayerPreferences().audioLanguage || navigator.language.slice(0, 2).toLowerCase();
  return preferred !== "en" && known(preferred) ? preferred : "";
}

export async function operationResult(api: Api, id: string) {
  for (;;) {
    const operation = await api.request<ProviderOperation>(`/api/v1/provider-operations/${id}`);
    if (operation.state === "ready") return operation;
    if (operation.state === "failed" || operation.state === "cancelled")
      throw new Error(operation.error_code ?? "provider_operation_failed");
    await new Promise((resolve) => setTimeout(resolve, 400));
  }
}

export function DiscoverDetails({
  api,
  identity,
  item,
  kind,
  run,
  onClose,
  onRequested,
  openRequests,
  openSettings,
}: {
  api: Api;
  identity: Identity;
  item: DiscoverItem;
  kind: string;
  run: (work: () => Promise<void>) => Promise<void>;
  onClose: () => void;
  onRequested: () => void;
  openRequests: () => void;
  openSettings: () => void;
}) {
  const restricted = kind === "adult" || kind === "hentai";
  const requestKind = kind === "adult" ? "movie" : kind === "hentai" ? "anime" : kind;
  const remembered = useMemo(readLastChoice, []);
  const [details, setDetails] = useState<Details | null>(null);
  const [integrations, setIntegrations] = useState<Integration[] | null>(null);
  const [libraries, setLibraries] = useState<Library[]>([]);
  const [library, setLibrary] = useState(remembered.libraries?.[kind] ?? "");
  const [folder, setFolder] = useState("");
  const [profiles, setProfiles] = useState<DecisionProfile[]>([]);
  const [profile, setProfile] = useState("");
  const [audio, setAudio] = useState(() => defaultAudio(remembered.audio));
  const [picked, setPicked] = useState<number[]>([]);
  const [episode, setEpisode] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const [details, libraries, integrations, profiles] = await Promise.all([
        api.request<Details>(`/api/v1/discover/details?kind=${kind}&id=${item.id}`),
        api.request<Library[]>("/api/v1/libraries"),
        identity.admin ? api.request<Integration[]>("/api/v1/integrations") : Promise.resolve([]),
        identity.admin
          ? api.request<DecisionProfile[]>("/api/v1/decision-profiles")
          : Promise.resolve([]),
      ]);
      if (!active) return;
      setDetails(details);
      setProfiles(profiles);
      setIntegrations(integrations.filter((integration) => integration.enabled));
      const targets = destinationLibraries(libraries, requestKind).filter(
        (entry) => !restricted || entry.protected,
      );
      setLibraries(targets);
      setLibrary((current) =>
        targets.some((entry) => entry.id === current) ? current : (targets[0]?.id ?? ""),
      );
    });
    return () => {
      active = false;
    };
  }, [api, identity.admin, item.id, kind, requestKind, restricted, run]);
  const seasons = details?.seasons ?? [];
  const indexer = integrations?.find((entry) => entry.kind === "newznab");
  const downloader = integrations?.find((entry) => isDownloader(entry.kind) && entry.can_import);
  const target = libraries.find((entry) => entry.id === library);
  const automatic = Boolean(indexer && downloader && target && !target.protected);
  const missing = !identity.admin
    ? null
    : integrations === null
      ? null
      : !indexer
        ? "Add an indexer to download automatically."
        : !downloader
          ? "Add SABnzbd to download automatically."
          : !libraries.length
            ? `Allow downloads into a ${restricted ? "protected " : ""}${requestKind === "movie" ? "movie" : requestKind === "anime" ? "anime" : "series"} library first.`
            : null;
  const availableSeasons = seasons.filter((season) => season.episodes > 0);
  const chosenProfile =
    profile || target?.decision_profile_id || profiles.find((entry) => entry.is_default)?.id || "";
  const requestScopes = (): RequestScope[] => {
    if (!picked.length) return [{ type: "title" }];
    if (picked.length === 1 && episode.trim())
      return [{ type: "episode", season: picked[0]!, episode: Number(episode) }];
    return picked.map((season) => ({ type: "season", season }));
  };
  const submit = () => {
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        const providers = await metadata_search_providers(api);
        const integrationId = providers.find((provider) => provider.provider === "tmdb")?.id;
        if (!integrationId) throw new Error("discover_unavailable");
        for (const scope of requestScopes()) {
          const started = await api.request<{ id: string }>(
            "/api/v1/requests/from-provider",
            "POST",
            {
              integration_id: integrationId,
              reference: { entity: item.entity, id: item.id, locale: "en-US" },
              kind: requestKind,
              scope,
              protected: restricted || (identity.admin && Boolean(target?.protected)),
            },
          );
          const finished = await operationResult(api, started.id);
          const created = (finished.result as { request: RequestCreated }).request;
          if (identity.admin && created.status === "monitoring" && automatic) {
            const existing = await api.request<{ generation: string } | null>(
              `/api/v1/requests/${created.id}/search-monitor`,
            );
            await api.request(`/api/v1/requests/${created.id}/search-monitor`, "PUT", {
              generation: existing?.generation ?? null,
              indexer_id: indexer!.id,
              decision_profile_id: chosenProfile || null,
              policy: audio ? { language: audio } : {},
              enabled: true,
              interval_seconds: 3600,
              next_search_at: null,
              automatic: {
                downloader_id: downloader!.id,
                library_id: library,
                folder_id: folder || null,
                category: "",
              },
            });
          }
        }
        if (identity.admin && target) {
          localStorage.setItem(
            lastChoiceKey,
            JSON.stringify({
              audio,
              libraries: { ...remembered.libraries, [kind]: library },
            } satisfies LastChoice),
          );
        }
        setSent(true);
        onRequested();
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  const owned = item.in_library;
  const pending = item.request || sent;
  return (
    <Modal title={item.title} className="discover-modal" onClose={onClose} busy={busy}>
      <div className="discover-details">
        {item.backdrop && (
          <DiscoverImageView
            api={api}
            file={item.backdrop}
            size="w1280"
            className="discover-details-backdrop"
          />
        )}
        <div className="discover-details-body">
          <DiscoverImageView
            api={api}
            file={item.poster}
            size="w342"
            className="discover-details-poster"
          />
          <div className="discover-details-text">
            <p className="discover-details-meta">
              {[
                item.year,
                details?.runtime ? `${details.runtime} min` : null,
                item.rating ? `★ ${item.rating.toFixed(1)}` : null,
                details?.status && details.status !== "Released" ? details.status : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </p>
            {details?.genres.length ? (
              <p className="discover-details-genres">{details.genres.join(", ")}</p>
            ) : null}
            {item.overview && <p className="discover-details-overview">{item.overview}</p>}
          </div>
        </div>
        {owned && !sent ? (
          <p className="discover-details-owned" role="status">
            Already in your library.
          </p>
        ) : null}
        {pending ? (
          <div className="discover-details-sent" role="status">
            <p>{sent ? "Requested." : "Already requested."}</p>
            <button type="button" onClick={openRequests}>
              View requests
            </button>
          </div>
        ) : (
          <form
            className="discover-request"
            aria-label="Request"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            {identity.admin && libraries.length > 0 && (
              <DestinationPicker
                libraries={libraries}
                kind={requestKind}
                library={library}
                folder={folder}
                onChange={(nextLibrary, nextFolder) => {
                  setLibrary(nextLibrary);
                  setFolder(nextFolder);
                }}
              />
            )}
            {item.entity === "tv" && availableSeasons.length > 0 && (
              <fieldset className="discover-seasons">
                <legend>Seasons</legend>
                <div>
                  <label className="discover-season">
                    <input
                      type="checkbox"
                      checked={!picked.length}
                      onChange={() => {
                        setPicked([]);
                        setEpisode("");
                      }}
                    />
                    <span>All</span>
                  </label>
                  {availableSeasons.map((season) => (
                    <label key={season.number} className="discover-season">
                      <input
                        type="checkbox"
                        checked={picked.includes(season.number)}
                        aria-label={`${season.name} (${season.episodes})`}
                        onChange={(event) => {
                          setEpisode("");
                          setPicked((current) =>
                            event.target.checked
                              ? [...current, season.number].sort((a, b) => a - b)
                              : current.filter((value) => value !== season.number),
                          );
                        }}
                      />
                      <span>{season.number === 0 ? "Specials" : season.number}</span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button className="primary" disabled={busy || integrations === null}>
              {busy ? "Requesting…" : owned ? "Request another version" : "Request"}
            </button>
            {identity.admin && libraries.length > 0 && (
              <Disclosure label="Decisions and language" expandedLabel="Decisions and language">
                <label>
                  Decision profile
                  <select
                    value={chosenProfile}
                    onChange={(event) => setProfile(event.target.value)}
                  >
                    {profiles.map((entry) => (
                      <option key={entry.id} value={entry.id}>
                        {entry.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Audio
                  <select value={audio} onChange={(event) => setAudio(event.target.value)}>
                    {audioOptions.map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                {picked.length === 1 && (
                  <label>
                    Single episode
                    <input
                      inputMode="numeric"
                      pattern="[0-9]{1,5}"
                      placeholder="All"
                      value={episode}
                      onChange={(event) => setEpisode(event.target.value)}
                    />
                  </label>
                )}
              </Disclosure>
            )}
            {missing && (
              <p className="discover-request-missing">
                {missing}{" "}
                <button type="button" className="link-button" onClick={openSettings}>
                  Open Settings
                </button>
              </p>
            )}
            {problem && <p role="alert">{problem}</p>}
          </form>
        )}
      </div>
    </Modal>
  );
}
