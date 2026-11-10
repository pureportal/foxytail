import type {
  DiscoverImage,
  DiscoverItem,
  Integration,
  Library,
  RequestCreated,
  RequestScope,
} from "@foxytail/contracts";
import { metadata_search_providers, type Api } from "@foxytail/sdk";
import { isDownloader } from "./integration-address.ts";
import { destinationLibraries } from "./library-folders.ts";
import { waitForProviderOperation } from "./provider-operations.ts";

export const discoverKinds = [
  ["movie", "Movies"],
  ["series", "Series"],
  ["anime", "Anime"],
  ["books", "Books"],
  ["music", "Music"],
  ["adult", "Adult"],
  ["hentai", "Hentai"],
] as const;
export type DiscoverKind = (typeof discoverKinds)[number][0];
export const restrictedDiscoverKinds: readonly DiscoverKind[] = ["adult", "hentai"];

export const discoverLists = [
  ["trending", "Trending"],
  ["popular", "Popular"],
  ["new", "New releases"],
  ["upcoming", "Coming soon"],
  ["top_rated", "Top rated"],
] as const;
export type DiscoverList = (typeof discoverLists)[number][0];

const kindLists: Partial<Record<DiscoverKind, readonly DiscoverList[]>> = {
  adult: ["new"],
  hentai: ["popular", "new", "top_rated"],
};

export function discoverListsFor(kind: DiscoverKind) {
  const allowed = kindLists[kind];
  return allowed ? discoverLists.filter(([list]) => allowed.includes(list)) : discoverLists;
}

export const discoverSorts = [
  ["", "Default order"],
  ["popular", "Most popular"],
  ["rating", "Highest rated"],
  ["newest", "Newest"],
] as const;

export type DiscoverSearch = {
  kind: DiscoverKind;
  query: string;
  genre: string;
  year: string;
  sort: string;
  language: string;
};

export function discoverPagePath(search: DiscoverSearch, page: number, list: DiscoverList | null) {
  const values = new URLSearchParams({ kind: search.kind, page: String(page) });
  if (search.query.trim()) values.set("query", search.query.trim());
  else if (list) values.set("list", list);
  for (const name of ["genre", "year", "sort", "language"] as const)
    if (search[name]) values.set(name, search[name]);
  return `/api/v1/discover?${values}`;
}

export type DiscoverImageSize = "w185" | "w342" | "w500" | "w1280";

export async function loadDiscoverImage(api: Api, size: DiscoverImageSize, file: string) {
  const image = await api.request<DiscoverImage>(
    `/api/v1/discover/images/${size}/${encodeURIComponent(file)}`,
  );
  return image.data_url;
}

export function discoverRequestKind(kind: DiscoverKind) {
  return kind === "adult" ? "movie" : kind === "hentai" ? "anime" : kind;
}

export function discoverItemState(item: DiscoverItem) {
  if (item.in_library) return "owned";
  if (!item.request) return null;
  return item.request.status === "needs_attention" ? "attention" : "requested";
}

export type DiscoverAcquisition = {
  libraries: Library[];
  downloader: Integration | null;
  missing: "indexer" | "downloader" | "library" | null;
};

export function discoverAcquisition(
  kind: DiscoverKind,
  libraries: Library[],
  integrations: Integration[],
): DiscoverAcquisition {
  const restricted = restrictedDiscoverKinds.includes(kind);
  const targets = destinationLibraries(libraries, discoverRequestKind(kind)).filter(
    (entry) => !restricted || entry.protected,
  );
  const enabled = integrations.filter((integration) => integration.enabled);
  const indexer = enabled.some((entry) => entry.kind === "newznab");
  const downloader = enabled.find((entry) => isDownloader(entry.kind) && entry.can_import) ?? null;
  return {
    libraries: targets,
    downloader: indexer && targets.length ? downloader : null,
    missing: !indexer ? "indexer" : !downloader ? "downloader" : !targets.length ? "library" : null,
  };
}

export function discoverAcquisitionHint(
  kind: DiscoverKind,
  missing: NonNullable<DiscoverAcquisition["missing"]>,
) {
  if (missing === "indexer") return "Add an indexer to download automatically.";
  if (missing === "downloader") return "Add SABnzbd to download automatically.";
  const requestKind = discoverRequestKind(kind);
  const name = requestKind === "movie" ? "movie" : requestKind === "anime" ? "anime" : "series";
  return `Allow downloads into a ${restrictedDiscoverKinds.includes(kind) ? "protected " : ""}${name} library first.`;
}

export function discoverScopes(seasons: readonly number[], episode: string): RequestScope[] {
  if (!seasons.length) return [{ type: "title" }];
  if (seasons.length === 1 && episode.trim())
    return [{ type: "episode", season: seasons[0]!, episode: Number(episode) }];
  return seasons.map((season) => ({ type: "season", season }));
}

export type DiscoverAutomatic = {
  downloader: string;
  decisionProfile: string | null;
  language: string;
};

export type ProviderRequest = {
  integration: string;
  reference: { entity: string; id: string; locale: string };
  kind: string;
  scope: RequestScope;
  protected: boolean;
};

export async function requestFromProvider(
  api: Api,
  request: ProviderRequest,
  automatic: DiscoverAutomatic | null,
) {
  const started = await api.request<{ id: string }>("/api/v1/requests/from-provider", "POST", {
    integration_id: request.integration,
    reference: request.reference,
    kind: request.kind,
    scope: request.scope,
    protected: request.protected,
  });
  const finished = await waitForProviderOperation(
    api,
    started.id,
    () => true,
    () => new Promise((resolve) => setTimeout(resolve, 400)),
  );
  if (!finished) throw new Error("provider_operation_failed");
  const created = (finished.result as { request: RequestCreated }).request;
  if (automatic && created.status === "monitoring") {
    const existing = await api.request<{ generation: string } | null>(
      `/api/v1/requests/${created.id}/search-monitor`,
    );
    await api.request(`/api/v1/requests/${created.id}/search-monitor`, "PUT", {
      generation: existing?.generation ?? null,
      decision_profile_id: automatic.decisionProfile,
      policy: automatic.language ? { language: automatic.language } : {},
      enabled: true,
      interval_seconds: 3600,
      next_search_at: null,
      automatic: { downloader_id: automatic.downloader, category: "" },
    });
  }
  return created;
}

export async function requestDiscoverTitle(
  api: Api,
  {
    item,
    kind,
    scopes,
    automatic,
  }: {
    item: DiscoverItem;
    kind: DiscoverKind;
    scopes: RequestScope[];
    automatic: DiscoverAutomatic | null;
  },
) {
  const providers = await metadata_search_providers(api);
  const integration = providers.find((provider) => provider.provider === "tmdb")?.id;
  if (!integration) throw new Error("discover_unavailable");
  for (const scope of scopes)
    await requestFromProvider(
      api,
      {
        integration,
        reference: { entity: item.entity, id: item.id, locale: "en-US" },
        kind: discoverRequestKind(kind),
        scope,
        protected: restrictedDiscoverKinds.includes(kind),
      },
      automatic,
    );
}
