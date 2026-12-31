import type {
  BookCategory,
  DiscoverDetails,
  DiscoverItem,
  DiscoverSeason,
  Integration,
  RequestScope,
} from "@foxytail/contracts";
import {
  allPages,
  get_playback_languages,
  get_title_details,
  get_wanted_settings,
  list_integrations,
  list_libraries,
  type Api,
} from "@foxytail/sdk";
import {
  bookRequestLanguages,
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverScopes,
  isProviderDiscoverKind,
  requestDiscoverTitle,
  type DiscoverAcquisition,
  type DiscoverKind,
  type RequestLanguage,
} from "./discover.ts";
import type { LanguageCategory } from "./playback-languages.ts";
import { mediaLanguages, versionCategoryOf, wantedResolution } from "./wanted.ts";

export type DiscoverTarget = {
  kind: DiscoverKind;
  item: DiscoverItem;
  integration: string;
};

export type DiscoverReference = {
  kind: DiscoverKind;
  id: string;
  category?: BookCategory;
};

export function discoverReference({ kind, item }: DiscoverTarget): DiscoverReference {
  return {
    kind,
    id: item.id,
    ...(kind === "books" ? { category: item.kind as BookCategory } : {}),
  };
}

export type DiscoverViewer = {
  admin: boolean;
  locales: readonly string[];
  audio?: string | undefined;
};

export const requestAudioOptions: readonly (readonly [string, string])[] = [
  ["", "Profile default"],
  ...mediaLanguages.slice(0, 6),
];

export type DiscoverTitleState = {
  item: DiscoverItem | null;
  integration: string;
  details: DiscoverDetails | null;
  acquisition: DiscoverAcquisition | null;
  mainResolution: number | null;
  seasons: readonly number[];
  episode: string;
  languages: readonly string[] | null;
  audio: string | null;
  requested: boolean;
  busy: boolean;
};

export type DiscoverRequestOptions = {
  seasons: DiscoverSeason[];
  languages: RequestLanguage[];
  chosenLanguages: readonly string[];
  requested: boolean;
  requestable: boolean;
  ready: boolean;
  label: string;
  tunable: boolean;
  versionable: boolean;
  versioned: boolean;
  missing: string | null;
};

export type SeasonChoice = {
  season: number | null;
  name: string;
  year: string;
  episodes: string;
  chosen: boolean;
};

function episodesLabel(count: number) {
  return `${count} ${count === 1 ? "episode" : "episodes"}`;
}

export function seasonChoices(
  seasons: readonly DiscoverSeason[],
  chosen: readonly number[],
): SeasonChoice[] {
  const regular = seasons.filter((season) => season.number > 0);
  return [
    {
      season: null,
      name: "All seasons",
      year: "",
      episodes: episodesLabel(regular.reduce((total, season) => total + season.episodes, 0)),
      chosen: !chosen.length,
    },
    ...seasons.map((season) => ({
      season: season.number,
      name: season.name,
      year: season.airDate?.slice(0, 4) ?? "",
      episodes: episodesLabel(season.episodes),
      chosen: chosen.includes(season.number),
    })),
  ];
}

function languageCategoryOf(kind: DiscoverKind): LanguageCategory {
  if (kind === "anime" || kind === "anime_movie" || kind === "hentai") return "anime";
  return kind === "series" ? "series" : "movies";
}

function requestLabel(kind: DiscoverKind, owned: boolean, automatic: boolean) {
  if (owned)
    return versionCategoryOf(kind) ? "Request missing episodes" : "Request another version";
  return automatic ? "Request and download" : "Request";
}

export function discoverRequestOptions(
  state: DiscoverTitleState,
  kind: DiscoverKind,
  { admin, locales }: DiscoverViewer,
): DiscoverRequestOptions {
  const { item, details, acquisition } = state;
  const owned = Boolean(item?.inLibrary);
  const video = Boolean(versionCategoryOf(kind));
  const languages = kind === "books" ? bookRequestLanguages(item, details, locales) : [];
  const chosenLanguages =
    state.languages ??
    locales
      .filter((code) => languages.some((choice) => choice.code === code && !choice.held))
      .slice(0, 1);
  const addingLanguages = Boolean(item?.request) && languages.some((choice) => !choice.held);
  const requested = state.requested || (Boolean(item?.request) && !addingLanguages);
  const automatic = Boolean(acquisition?.automatic);
  const versionable = admin && video && automatic;
  return {
    seasons:
      item?.entity === "tv"
        ? (details?.seasons ?? [])
            .filter((season) => season.episodes > 0)
            .sort((a, b) => Number(a.number === 0) - Number(b.number === 0))
        : [],
    languages,
    chosenLanguages,
    requested,
    requestable: !(owned && video && item?.entity === "movie"),
    ready: !state.busy && acquisition !== null && (!languages.length || chosenLanguages.length > 0),
    label: requestLabel(kind, owned, automatic),
    tunable: admin && !isProviderDiscoverKind(kind) && Boolean(acquisition?.libraries.length),
    versionable,
    versioned: versionable && (owned || requested),
    missing:
      admin && item && acquisition?.missing
        ? discoverAcquisitionHint(kind, item, acquisition.missing)
        : null,
  };
}

export class DiscoverTitle {
  private state: DiscoverTitleState;
  private listeners = new Set<() => void>();
  private api: Api;
  private reference: DiscoverReference;
  private viewer: DiscoverViewer;

  constructor(
    api: Api,
    reference: DiscoverReference,
    viewer: DiscoverViewer,
    known: DiscoverTarget | null = null,
  ) {
    this.api = api;
    this.reference = reference;
    this.viewer = viewer;
    this.state = {
      item: known?.item ?? null,
      integration: known?.integration ?? "",
      details: null,
      acquisition: null,
      mainResolution: null,
      seasons: [],
      episode: "",
      languages: null,
      audio: null,
      requested: false,
      busy: false,
    };
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(patch: Partial<DiscoverTitleState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private async details(): Promise<Partial<DiscoverTitleState>> {
    const { kind, id, category } = this.reference;
    const details = await get_title_details(this.api, { kind, id, category });
    return {
      details,
      integration: details.integrationId,
      item: details.item ?? this.state.item,
    };
  }

  private async acquisition() {
    const { kind } = this.reference;
    const { admin } = this.viewer;
    const [libraries, integrations, settings, languages] = await Promise.all([
      allPages((query) => list_libraries(this.api, query)),
      admin
        ? allPages((query) => list_integrations(this.api, query))
        : Promise.resolve<Integration[]>([]),
      admin && versionCategoryOf(kind) ? get_wanted_settings(this.api) : Promise.resolve(null),
      get_playback_languages(this.api),
    ]);
    const spoken = languages[languageCategoryOf(kind)].audioLanguages[0];
    return (item: DiscoverItem): Partial<DiscoverTitleState> => ({
      acquisition: discoverAcquisition(kind, item, libraries, integrations),
      mainResolution: settings && wantedResolution(settings.settings.versions, kind),
      audio: this.defaultAudio(spoken),
    });
  }

  private defaultAudio(spoken: string | undefined) {
    const offered = (language: string) => requestAudioOptions.some(([code]) => code === language);
    const { audio, locales } = this.viewer;
    if (audio !== undefined && offered(audio)) return audio;
    const language = spoken || locales[0]?.slice(0, 2) || "";
    return language !== "en" && offered(language) ? language : "";
  }

  async load() {
    const [details, acquisition] = await Promise.all([this.details(), this.acquisition()]);
    if (!details.item) throw new Error("unavailable");
    this.publish({ ...details, ...acquisition(details.item) });
  }

  async prepare() {
    const acquisition = await this.acquisition();
    if (this.state.item) this.publish(acquisition(this.state.item));
  }

  chooseSeasons(seasons: readonly number[]) {
    this.publish({ seasons: [...seasons].sort((a, b) => a - b), episode: "" });
  }

  toggleSeason(season: number) {
    const { seasons } = this.state;
    this.chooseSeasons(
      seasons.includes(season) ? seasons.filter((value) => value !== season) : [...seasons, season],
    );
  }

  chooseEpisode(episode: string) {
    this.publish({ episode: episode.replace(/\D/g, "") });
  }

  chooseLanguages(languages: readonly string[]) {
    this.publish({ languages });
  }

  chooseAudio(audio: string) {
    this.publish({ audio });
  }

  private async send(scopes: RequestScope[], resolution: number | null) {
    const { kind } = this.reference;
    const { item, integration, acquisition, audio } = this.state;
    if (!item) return;
    this.publish({ busy: true });
    try {
      await requestDiscoverTitle(this.api, {
        item,
        kind,
        integration,
        scopes,
        languages: discoverRequestOptions(this.state, kind, this.viewer).chosenLanguages,
        automatic:
          this.viewer.admin && acquisition?.automatic
            ? { language: isProviderDiscoverKind(kind) ? "" : (audio ?? "") }
            : null,
        resolution,
      });
    } finally {
      this.publish({ busy: false });
    }
  }

  async request() {
    await this.send(discoverScopes(this.state.seasons, this.state.episode), null);
    this.publish({ requested: true });
  }

  async requestVersion(resolution: number) {
    await this.send([{ type: "title" }], resolution);
    const { item } = this.state;
    if (item)
      this.publish({
        item: {
          ...item,
          versions: [...(item.versions ?? []), { resolution, held: false, request: null }],
        },
      });
  }
}

export async function requestDiscovered(api: Api, target: DiscoverTarget, viewer: DiscoverViewer) {
  const title = new DiscoverTitle(api, discoverReference(target), viewer, target);
  await title.prepare();
  await title.request();
}
