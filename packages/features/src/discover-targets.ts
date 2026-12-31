import type { DiscoverItem, FollowedSeries, MediaRequest } from "@foxytail/contracts";
import type { DiscoverTarget } from "./discover-title.ts";
import type { DiscoverKind } from "./discover.ts";

const videoEntities: Partial<Record<string, "movie" | "tv">> = {
  movie: "movie",
  series: "tv",
  anime: "tv",
};
const bookKinds = ["book", "children", "comic", "manga"];

function discoverKind({
  kind,
  provider,
  protected: restricted,
}: MediaRequest): DiscoverKind | null {
  const video = videoEntities[kind];
  if (video) {
    if (provider !== `tmdb:${video}`) return null;
    if (restricted) return kind === "movie" ? "adult" : kind === "anime" ? "hentai" : null;
    return kind as DiscoverKind;
  }
  if (kind === "music") return provider === "musicbrainz:release-group" ? "music" : null;
  const catalog = kind === "manga" ? "anilist:manga" : "openlibrary:work";
  return bookKinds.includes(kind) && provider === catalog ? "books" : null;
}

export function seriesDiscoverTarget({
  tmdbId,
  title,
  poster,
}: Pick<FollowedSeries, "tmdbId" | "title" | "poster">): DiscoverTarget {
  return {
    kind: "series",
    item: {
      id: tmdbId,
      entity: "tv",
      kind: "series",
      title,
      creators: [],
      votes: 0,
      poster: poster ?? null,
      genres: [],
    },
    integration: "",
  };
}

export function requestDiscoverTarget(request: MediaRequest): DiscoverTarget | null {
  const kind = discoverKind(request);
  if (!kind || !request.externalId) return null;
  const item: DiscoverItem = {
    id: request.externalId,
    entity: request.provider!.split(":")[1]!,
    kind: request.kind,
    title: request.title,
    creators: [],
    year: request.year ?? null,
    votes: 0,
    poster: request.poster ?? null,
    genres: [],
    request: { id: request.id, status: request.status },
  };
  return { kind, item, integration: "" };
}
