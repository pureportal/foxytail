import { useEffect, useMemo, useState } from "react";
import {
  mediaLanguages,
  bookCategoryLabels,
  bookRequestLanguages,
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverDetailsPath,
  discoverScopes,
  isProviderDiscoverKind,
  languageTag,
  message,
  requestDiscoverTitle,
  type DiscoverAcquisition,
  type DiscoverKind,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import type {
  BookCategory,
  DecisionProfile,
  DiscoverDetails as Details,
  DiscoverItem,
  Identity,
  Integration,
  Library,
} from "@foxytail/contracts";
import { DiscoverPlaceholder } from "./DiscoverBrowse";
import "./chips.css";
import { DiscoverImageView } from "./DiscoverPoster";
import { Disclosure } from "./Disclosure";
import { LanguageChoices } from "./LanguageChoices";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { readPlayerPreferences } from "./playerPreferences";

const audioOptions: readonly (readonly [string, string])[] = [
  ["", "Profile default"],
  ...mediaLanguages.slice(0, 6),
];

const lastChoiceKey = "foxytail.request-choice";

type LastChoice = { audio?: string };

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

function facts(kind: DiscoverKind, item: DiscoverItem, details: Details | null) {
  const rating = item.rating ? `★ ${item.rating.toFixed(1)}` : null;
  if (kind === "music") return [item.format, item.release_date ?? item.year];
  if (kind === "books")
    return [
      Object.hasOwn(bookCategoryLabels, item.kind)
        ? bookCategoryLabels[item.kind as BookCategory]
        : null,
      item.format,
      item.year,
      details?.volumes ? `${details.volumes} volumes` : null,
      details?.pages ? `${details.pages} pages` : null,
      rating,
    ];
  return [
    item.year,
    details?.runtime ? `${details.runtime} min` : null,
    rating,
    details?.status && details.status !== "Released" ? details.status : null,
  ];
}

export function DiscoverDetails({
  api,
  identity,
  item,
  integration,
  kind,
  run,
  onClose,
  onRequested,
  openRequests,
  openSettings,
  openLibrary,
}: {
  api: Api;
  identity: Identity;
  item: DiscoverItem;
  integration: string;
  kind: DiscoverKind;
  run: (work: () => Promise<void>) => Promise<void>;
  onClose: () => void;
  onRequested: () => void;
  openRequests: () => void;
  openSettings: () => void;
  openLibrary?: () => void;
}) {
  const provider = isProviderDiscoverKind(kind);
  const remembered = useMemo(readLastChoice, []);
  const [details, setDetails] = useState<Details | null>(null);
  const [acquisition, setAcquisition] = useState<DiscoverAcquisition | null>(null);
  const [profiles, setProfiles] = useState<DecisionProfile[]>([]);
  const [profile, setProfile] = useState("");
  const [audio, setAudio] = useState(() => defaultAudio(remembered.audio));
  const [picked, setPicked] = useState<number[]>([]);
  const [episode, setEpisode] = useState("");
  const wanted = useMemo(() => navigator.languages.map(languageTag), []);
  const [languages, setLanguages] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const [details, libraries, integrations, profiles] = await Promise.all([
        api.request<Details>(discoverDetailsPath(kind, item)),
        api.request<Library[]>("/api/v1/libraries"),
        identity.admin ? api.request<Integration[]>("/api/v1/integrations") : Promise.resolve([]),
        identity.admin && !provider
          ? api.request<DecisionProfile[]>("/api/v1/decision-profiles")
          : Promise.resolve([]),
      ]);
      if (!active) return;
      setDetails(details);
      setProfiles(profiles);
      setAcquisition(discoverAcquisition(kind, item, libraries, integrations));
    });
    return () => {
      active = false;
    };
  }, [api, identity.admin, item, kind, provider, run]);
  const seasons = details?.seasons ?? [];
  const libraries = acquisition?.libraries ?? [];
  const missing =
    identity.admin && acquisition?.missing
      ? discoverAcquisitionHint(kind, item, acquisition.missing)
      : null;
  const availableSeasons = seasons.filter((season) => season.episodes > 0);
  const chosenProfile = profile || profiles.find((entry) => entry.is_default)?.id || "";
  const overview = item.overview ?? details?.overview;
  const languageChoices = kind === "books" ? bookRequestLanguages(item, details, wanted) : [];
  const chosenLanguages =
    languages ??
    wanted
      .filter((code) => languageChoices.some((choice) => choice.code === code && !choice.held))
      .slice(0, 1);
  const addingLanguages = Boolean(item.request) && languageChoices.some((choice) => !choice.held);
  const submit = () => {
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        const downloader = identity.admin ? acquisition?.downloader : null;
        await requestDiscoverTitle(api, {
          item,
          kind,
          integration,
          scopes: discoverScopes(picked, episode),
          languages: chosenLanguages,
          automatic: downloader
            ? {
                downloader: downloader.id,
                decisionProfile: chosenProfile || null,
                language: provider ? "" : audio,
              }
            : null,
        });
        if (identity.admin && !provider)
          localStorage.setItem(lastChoiceKey, JSON.stringify({ audio } satisfies LastChoice));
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
  const pending = (item.request && !addingLanguages) || sent;
  return (
    <Modal title={item.title} className="discover-modal" onClose={onClose} busy={busy}>
      <div className="discover-details" data-kind={kind}>
        {item.backdrop ? (
          <DiscoverImageView
            api={api}
            file={item.backdrop}
            size="w1280"
            className="discover-details-backdrop"
          />
        ) : (
          item.poster && (
            <DiscoverImageView
              api={api}
              file={item.poster}
              size="w342"
              className="discover-details-backdrop discover-details-wash"
            />
          )
        )}
        <div className="discover-details-body">
          <span className="discover-details-poster">
            <span className="discover-card-missing" aria-hidden="true">
              <DiscoverPlaceholder kind={kind} item={item} />
            </span>
            <DiscoverImageView api={api} file={item.poster} size="w342" />
          </span>
          <div className="discover-details-text">
            {item.creators.length > 0 && (
              <p className="discover-details-creators">{item.creators.join(", ")}</p>
            )}
            <p className="discover-details-meta">
              {facts(kind, item, details).filter(Boolean).join(" · ")}
            </p>
            {details?.genres.length ? (
              <p className="discover-details-genres">{details.genres.join(", ")}</p>
            ) : null}
            {details?.tagline && <p className="discover-details-tagline">{details.tagline}</p>}
            {overview && <p className="discover-details-overview">{overview}</p>}
          </div>
        </div>
        {owned && !sent ? (
          <div className="discover-details-owned" role="status">
            <p>Already in your library.</p>
            {openLibrary && (
              <button type="button" className="button-with-icon" onClick={openLibrary}>
                <Icon name={kind === "music" ? "music" : "book"} />
                Open in library
              </button>
            )}
          </div>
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
            {item.entity === "tv" && availableSeasons.length > 0 && (
              <fieldset className="chips">
                <legend>Seasons</legend>
                <div>
                  <label className="chip">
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
                    <label key={season.number} className="chip">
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
            {languageChoices.length > 0 && (
              <LanguageChoices
                choices={languageChoices}
                chosen={chosenLanguages}
                onChange={setLanguages}
              />
            )}
            <button
              className="primary"
              disabled={
                busy ||
                acquisition === null ||
                (languageChoices.length > 0 && !chosenLanguages.length)
              }
            >
              {busy
                ? "Requesting…"
                : owned
                  ? "Request another version"
                  : acquisition?.downloader
                    ? "Request and download"
                    : "Request"}
            </button>
            {identity.admin && !provider && libraries.length > 0 && (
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
