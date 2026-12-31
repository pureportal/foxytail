import type {
  BookCategory,
  DiscoverDetails,
  DiscoverImage,
  DiscoverItem,
  DiscoverPage,
  Integration,
  Library,
  RequestScope,
  RequestState,
} from "@foxytail/contracts";
import {
  allPages,
  get_search_monitor,
  list_genres,
  request_title,
  update_search_monitor,
  type Api,
} from "@foxytail/sdk";
import { bookCategoryLabels } from "./books.ts";
import { mediaLanguages } from "./wanted.ts";
import { destinationLibraries } from "./library-folders.ts";
import { waitForProviderOperation } from "./provider-operations.ts";
import { cachedImage, imageCacheKey } from "./image-cache.ts";

export const discoverKinds = [
  "movie",
  "anime_movie",
  "series",
  "anime",
  "books",
  "music",
  "adult",
  "hentai",
] as const;
export type DiscoverKind = (typeof discoverKinds)[number];
export const discoverTabs: readonly (readonly [DiscoverKind, string])[] = [
  ["movie", "Movies"],
  ["series", "Series"],
  ["books", "Books"],
  ["music", "Music"],
  ["adult", "Adult"],
  ["hentai", "Hentai"],
];

export function discoverTab(kind: DiscoverKind): DiscoverKind {
  if (kind === "anime_movie") return "movie";
  return kind === "anime" ? "series" : kind;
}

export function discoverVariants(kind: DiscoverKind): readonly (readonly [DiscoverKind, string])[] {
  const tab = discoverTab(kind);
  if (tab === "movie")
    return [
      ["movie", "All"],
      ["anime_movie", "Anime"],
    ];
  if (tab === "series")
    return [
      ["series", "All"],
      ["anime", "Anime"],
    ];
  return [];
}
export const restrictedDiscoverKinds: readonly DiscoverKind[] = ["adult", "hentai"];
export const discoverBookCategories: readonly BookCategory[] = [
  "book",
  "children",
  "comic",
  "manga",
];

export function isProviderDiscoverKind(kind: DiscoverKind) {
  return kind === "books" || kind === "music";
}

export const discoverLists = [
  ["trending", "Trending"],
  ["popular", "Popular"],
  ["new", "New releases"],
  ["upcoming", "Coming soon"],
  ["top_rated", "Top rated"],
] as const;
export type DiscoverList = (typeof discoverLists)[number][0];

const musicListLabels: Record<DiscoverList, string> = {
  trending: "Trending this week",
  popular: "Popular this year",
  new: "New releases",
  upcoming: "Coming soon",
  top_rated: "All-time favorites",
};

function allowedLists(kind: DiscoverKind, category: BookCategory): readonly DiscoverList[] | null {
  if (kind === "adult") return ["popular", "new", "top_rated"];
  if (kind === "hentai") return ["popular", "new", "upcoming", "top_rated"];
  if (kind === "books" && category !== "manga") return ["trending", "popular", "new", "top_rated"];
  return null;
}

export function discoverListsFor(
  kind: DiscoverKind,
  category: BookCategory = "book",
): readonly (readonly [DiscoverList, string])[] {
  const allowed = allowedLists(kind, category);
  const lists = allowed ? discoverLists.filter(([list]) => allowed.includes(list)) : discoverLists;
  return kind === "music" ? lists.map(([list]) => [list, musicListLabels[list]] as const) : lists;
}

export const discoverSorts = [
  ["", "Default order"],
  ["popular", "Most popular"],
  ["rating", "Highest rated"],
  ["newest", "Newest"],
] as const;

export const discoverLanguages = [
  ["", "Any language"],
  ["en", "English"],
  ["de", "German"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
] as const;

export type DiscoverFilterSupport = {
  genre: boolean;
  year: boolean;
  language: boolean;
  sort: boolean;
};

export function discoverFiltersFor(
  kind: DiscoverKind,
  category: BookCategory = "book",
): DiscoverFilterSupport {
  if (kind === "music") return { genre: false, year: false, language: false, sort: false };
  const japanese =
    kind === "anime" ||
    kind === "anime_movie" ||
    kind === "hentai" ||
    (kind === "books" && category === "manga");
  return { genre: true, year: true, language: !japanese, sort: true };
}

export function discoverSearchCopy(kind: DiscoverKind, category: BookCategory = "book") {
  if (kind === "music") return { label: "Search music", placeholder: "Albums or artists" };
  if (kind === "books")
    return category === "manga"
      ? { label: "Search manga", placeholder: "Manga titles" }
      : { label: "Search books", placeholder: "Titles or authors" };
  return { label: "Search titles", placeholder: "Search movies and series" };
}

export type DiscoverSearch = {
  kind: DiscoverKind;
  category: BookCategory;
  query: string;
  genre: string;
  year: string;
  sort: string;
  language: string;
  keyword: string;
  locales: readonly string[];
};

function scoped(kind: DiscoverKind, category: BookCategory) {
  const values = new URLSearchParams({ kind });
  if (kind === "books") values.set("category", category);
  return values;
}

export function discoverPagePath(
  search: DiscoverSearch,
  cursor: string | null,
  list: DiscoverList | null,
) {
  const values = scoped(search.kind, search.category);
  if (cursor) values.set("cursor", cursor);
  if (search.query.trim()) {
    values.set("query", search.query.trim());
    if (search.locales.length && !isProviderDiscoverKind(search.kind))
      values.set("locales", search.locales.join(","));
  } else if (list) values.set("list", list);
  const supported = discoverFiltersFor(search.kind, search.category);
  for (const name of ["genre", "year", "sort", "language"] as const)
    if (search[name] && supported[name]) values.set(name, search[name]);
  if (search.keyword && !isProviderDiscoverKind(search.kind)) values.set("keyword", search.keyword);
  return `/api/v1/featured-titles?${values}`;
}

export type UnownedKind = "movie" | "series";
export type UnownedTitle = { kind: UnownedKind; item: DiscoverItem };
export type UnownedTitles = { integration: string; titles: UnownedTitle[] };

export const emptyUnownedTitles: UnownedTitles = { integration: "", titles: [] };

export function unownedKinds(scope: string): readonly UnownedKind[] {
  if (scope === "all") return ["movie", "series"];
  if (scope === "movies") return ["movie"];
  return scope === "series" ? ["series"] : [];
}

export async function searchUnownedTitles(
  api: Api,
  query: string,
  locales: readonly string[],
  kinds: readonly UnownedKind[],
): Promise<UnownedTitles> {
  const pages = await Promise.all(
    kinds.map((kind) =>
      api.request<DiscoverPage>(
        discoverPagePath(
          {
            kind,
            category: "book",
            query,
            genre: "",
            year: "",
            sort: "",
            language: "",
            keyword: "",
            locales,
          },
          null,
          null,
        ),
      ),
    ),
  );
  const unowned = pages.map((page) => page.items.filter((item) => !item.inLibrary));
  const longest = Math.max(0, ...unowned.map((items) => items.length));
  return {
    integration: pages[0]?.integrationId ?? "",
    titles: Array.from({ length: longest }, (_, rank) =>
      unowned.flatMap((items, index) => {
        const item = items[rank];
        return item ? [{ kind: kinds[index]!, item }] : [];
      }),
    ).flat(),
  };
}

export function discoverGenres(api: Api, kind: DiscoverKind, category: BookCategory = "book") {
  return allPages((query) =>
    list_genres(api, { ...query, kind, category: kind === "books" ? category : undefined }),
  );
}

export function discoverProviderSetup(code: string | null, category: BookCategory) {
  if (code === "book_provider_required") return category === "manga" ? "AniList" : "Open Library";
  if (code === "music_provider_required" || code === "provider_contact_required")
    return "MusicBrainz";
  if (code === "discover_unavailable") return "TMDB";
  return null;
}

export function discoverItemMeta(item: DiscoverItem, kind: DiscoverKind) {
  const rating = item.rating ? `★ ${item.rating.toFixed(1)}` : null;
  if (kind === "music")
    return [item.creators[0], item.format, item.year].filter(Boolean).join(" · ");
  if (kind === "books") return [item.creators[0], item.year, rating].filter(Boolean).join(" · ");
  return [item.year ?? "TBA", rating].filter(Boolean).join(" · ");
}

export function providerTitleFacts(item: DiscoverItem, details: DiscoverDetails | null) {
  const facts =
    item.entity === "release-group"
      ? [item.format, item.releaseDate ?? item.year]
      : [
          Object.hasOwn(bookCategoryLabels, item.kind)
            ? bookCategoryLabels[item.kind as BookCategory]
            : null,
          item.format,
          item.year,
          details?.volumes ? `${details.volumes} volumes` : null,
          details?.pages ? `${details.pages} pages` : null,
          item.rating ? `★ ${item.rating.toFixed(1)}` : null,
        ];
  return facts.filter(Boolean).map(String);
}

export type DiscoverImageSize = "w185" | "w342" | "w500" | "w780" | "w1280";

export async function loadDiscoverImage(api: Api, size: DiscoverImageSize, file: string) {
  const image = await cachedImage(
    imageCacheKey(api, "discover", size, file),
    (value): value is DiscoverImage =>
      typeof value === "object" &&
      value !== null &&
      typeof (value as DiscoverImage).data_url === "string",
    () => api.request<DiscoverImage>(`/api/v1/discover/images/${size}/${encodeURIComponent(file)}`),
  );
  return image.data_url;
}

export function discoverRequestKind(kind: DiscoverKind, item: DiscoverItem) {
  if (kind === "adult" || kind === "anime_movie") return "movie";
  if (kind === "hentai") return "anime";
  if (kind === "books") return item.kind;
  return kind;
}

export function discoverItemState(item: DiscoverItem) {
  if (item.inLibrary) return "owned";
  if (!item.request) return null;
  if (item.request.status === "needs_attention") return "attention";
  return item.request.status === "available" ? "owned" : "requested";
}

export type DiscoverAcquisition = {
  libraries: Library[];
  automatic: boolean;
  missing: "indexer" | "library" | null;
};

export function discoverAcquisition(
  kind: DiscoverKind,
  item: DiscoverItem,
  libraries: Library[],
  integrations: Integration[],
): DiscoverAcquisition {
  const targets = destinationLibraries(libraries, discoverRequestKind(kind, item));
  const enabled = integrations.filter((integration) => integration.enabled);
  const indexer = enabled.some((entry) => entry.kind === "newznab");
  return {
    libraries: targets,
    automatic: indexer && targets.length > 0,
    missing: !indexer ? "indexer" : !targets.length ? "library" : null,
  };
}

function requestKindName(kind: string) {
  if (kind === "movie" || kind === "anime" || kind === "music") return kind;
  if (kind === "series") return "series";
  return Object.hasOwn(bookCategoryLabels, kind)
    ? bookCategoryLabels[kind as BookCategory].toLowerCase()
    : kind;
}

export function discoverAcquisitionHint(
  kind: DiscoverKind,
  item: DiscoverItem,
  missing: NonNullable<DiscoverAcquisition["missing"]>,
) {
  if (missing === "indexer") return "Add an indexer to download automatically.";
  const name = requestKindName(discoverRequestKind(kind, item));
  return `Allow downloads into ${/^[aeiou]/.test(name) ? "an" : "a"} ${name} library first.`;
}

export function discoverScopes(seasons: readonly number[], episode: string): RequestScope[] {
  if (!seasons.length) return [{ type: "title" }];
  if (seasons.length === 1 && episode.trim())
    return [{ type: "episode", season: seasons[0]!, episode: Number(episode) }];
  return seasons.map((season) => ({ type: "season", season }));
}

export type RequestLanguage = { code: string; name: string; held: boolean };

export function bookRequestLanguages(
  item: DiscoverItem | null,
  details: Pick<DiscoverDetails, "languages"> | null,
  preferred: readonly string[],
): RequestLanguage[] {
  const held = new Set([...(item?.libraryLanguages ?? []), ...(item?.request?.languages ?? [])]);
  const editions = details?.languages.length
    ? details.languages
    : mediaLanguages.slice(0, 6).map(([code]) => code);
  return mediaLanguages
    .filter(([code]) => held.has(code) || preferred.includes(code) || editions.includes(code))
    .map(([code, name]) => ({ code, name, held: held.has(code) }));
}

export type DiscoverAutomatic = {
  language: string;
};

export type ProviderRequest = {
  integration: string;
  reference: { entity: string; id: string; locale: string };
  kind: string;
  scope: RequestScope;
  protected: boolean;
  languages: readonly string[];
  resolution?: number | null;
};

export async function requestFromProvider(
  api: Api,
  request: ProviderRequest,
  automatic: DiscoverAutomatic | null,
) {
  const started = await request_title(api, {
    integrationId: request.integration,
    reference: request.reference,
    kind: request.kind,
    scope: request.scope,
    protected: request.protected,
    languages: [...request.languages],
    resolution: request.resolution ?? null,
  });
  const finished = await waitForProviderOperation(
    api,
    started.id,
    () => true,
    () => new Promise((resolve) => setTimeout(resolve, 400)),
  );
  if (finished?.result?.type !== "request") throw new Error("provider_operation_failed");
  const created = finished.result.request;
  if (automatic && created.status === "monitoring") {
    const existing = await get_search_monitor(api, { id: created.id });
    await update_search_monitor(
      api,
      { id: created.id },
      {
        generation: existing?.generation ?? null,
        language: automatic.language || null,
        enabled: true,
        intervalSeconds: 3600,
        nextSearchAt: null,
        automatic: true,
      },
    );
  }
  return created;
}

export async function requestDiscoverTitle(
  api: Api,
  {
    item,
    kind,
    integration,
    scopes,
    languages,
    automatic,
    resolution = null,
  }: {
    item: DiscoverItem;
    kind: DiscoverKind;
    integration: string;
    scopes: RequestScope[];
    languages: readonly string[];
    automatic: DiscoverAutomatic | null;
    resolution?: number | null;
  },
) {
  const created: RequestState[] = [];
  for (const scope of scopes)
    created.push(
      await requestFromProvider(
        api,
        {
          integration,
          reference: {
            entity: item.entity,
            id: item.id,
            locale: isProviderDiscoverKind(kind) ? "en" : "en-US",
          },
          kind: discoverRequestKind(kind, item),
          scope,
          protected: restrictedDiscoverKinds.includes(kind),
          languages,
          resolution,
        },
        automatic,
      ),
    );
  return created;
}
