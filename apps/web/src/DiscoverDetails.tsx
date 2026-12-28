import { useEffect, useMemo, useState } from "react";
import {
  mediaLanguages,
  bookCategoryLabels,
  bookRequestLanguages,
  canFollowDiscovered,
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverDetailsPath,
  discoverScopes,
  isProviderDiscoverKind,
  languageTag,
  message,
  requestDiscoverTitle,
  versionCategoryOf,
  wantedResolution,
  type DiscoverAcquisition,
  type DiscoverKind,
  type LanguageCategory,
} from "@foxytail/features";
import {
  allPages,
  get_playback_languages,
  get_wanted_settings as wantedSettings,
  list_integrations,
  list_libraries,
  type Api,
} from "@foxytail/sdk";
import type {
  BookCategory,
  DiscoverDetails as Details,
  DiscoverItem,
  DiscoverVersion,
  Identity,
  Integration,
} from "@foxytail/contracts";
import { DiscoverPlaceholder } from "./DiscoverBrowse";
import { DiscoverFollow } from "./DiscoverFollow";
import "./chips.css";
import { DiscoverImageView } from "./DiscoverPoster";
import { Disclosure } from "./Disclosure";
import { LanguageChoices } from "./LanguageChoices";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import { Modal } from "./Modal";
import { RequestVersions } from "./RequestVersions";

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

function languageCategoryOf(kind: DiscoverKind): LanguageCategory {
  if (kind === "anime" || kind === "anime_movie" || kind === "hentai") return "anime";
  return kind === "series" ? "series" : "movies";
}

function defaultAudio(saved: string | undefined, preferred: string | undefined) {
  const known = (value: string) => audioOptions.some(([option]) => option === value);
  if (saved !== undefined && known(saved)) return saved;
  const language = preferred || navigator.language.slice(0, 2).toLowerCase();
  return language !== "en" && known(language) ? language : "";
}

function facts(kind: DiscoverKind, item: DiscoverItem, details: Details | null) {
  const rating = item.rating ? `★ ${item.rating.toFixed(1)}` : null;
  if (kind === "music") return [item.format, item.releaseDate ?? item.year];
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
  onRequested?: () => void;
  openRequests: () => void;
  openSettings: () => void;
  openLibrary?: () => void;
}) {
  const provider = isProviderDiscoverKind(kind);
  const remembered = useMemo(readLastChoice, []);
  const [details, setDetails] = useState<Details | null>(null);
  const [acquisition, setAcquisition] = useState<DiscoverAcquisition | null>(null);
  const [versions, setVersions] = useState<DiscoverVersion[]>(() => item.versions ?? []);
  const [skip, setSkip] = useState<number[]>([]);
  const [audio, setAudio] = useState(() => defaultAudio(remembered.audio, undefined));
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
      const [details, libraries, integrations, settings, playbackLanguages] = await Promise.all([
        api.request<Details>(discoverDetailsPath(kind, item)),
        allPages((query) => list_libraries(api, query)),
        identity.admin
          ? allPages((query) => list_integrations(api, query))
          : Promise.resolve<Integration[]>([]),
        identity.admin && versionCategoryOf(kind) ? wantedSettings(api) : Promise.resolve(null),
        get_playback_languages(api),
      ]);
      if (!active) return;
      setDetails(details);
      setAudio(
        defaultAudio(
          remembered.audio,
          playbackLanguages[languageCategoryOf(kind)].audioLanguages[0],
        ),
      );
      const main = settings && wantedResolution(settings.settings.versions, kind);
      setSkip(main ? [main] : []);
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
        const automatic = identity.admin && acquisition?.automatic;
        await requestDiscoverTitle(api, {
          item,
          kind,
          integration,
          scopes: discoverScopes(picked, episode),
          languages: chosenLanguages,
          automatic: automatic ? { language: provider ? "" : audio } : null,
        });
        if (identity.admin && !provider)
          localStorage.setItem(lastChoiceKey, JSON.stringify({ audio } satisfies LastChoice));
        setSent(true);
        onRequested?.();
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  const requestVersion = (resolution: number) => {
    setBusy(true);
    setProblem("");
    void (async () => {
      try {
        await requestDiscoverTitle(api, {
          item,
          kind,
          integration,
          scopes: [{ type: "title" }],
          languages: [],
          automatic: { language: provider ? "" : audio },
          resolution,
        });
        setVersions((current) => [...current, { resolution, held: false, request: null }]);
        onRequested?.();
      } catch (error) {
        setProblem(message(error));
      } finally {
        setBusy(false);
      }
    })();
  };
  const owned = item.inLibrary;
  const pending = (item.request && !addingLanguages) || sent;
  const video = Boolean(versionCategoryOf(kind));
  const mainRequest = !(owned && video && item.entity === "movie");
  const extraVersions = identity.admin && video && acquisition?.automatic && (owned || pending);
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
            {canFollowDiscovered(kind, item, identity.child) && (
              <DiscoverFollow api={api} tmdbId={item.id} run={run} />
            )}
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
        {!mainRequest ? null : pending ? (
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
              {acquisition === null && <Spinner />}
              {busy
                ? "Requesting…"
                : owned
                  ? video
                    ? "Request missing episodes"
                    : "Request another version"
                  : acquisition?.automatic
                    ? "Request and download"
                    : "Request"}
            </button>
            {identity.admin && !provider && libraries.length > 0 && (
              <Disclosure label="Options" expandedLabel="Options">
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
        {extraVersions && (
          <RequestVersions
            versions={versions}
            skip={skip}
            disabled={busy}
            request={requestVersion}
          />
        )}
        {problem && (pending || !mainRequest) && <p role="alert">{problem}</p>}
      </div>
    </Modal>
  );
}
