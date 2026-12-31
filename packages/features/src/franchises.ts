import { allPages, get_franchise, list_franchises, type Api } from "@foxytail/sdk";
import type {
  DiscoverItem,
  FranchiseDetail,
  FranchisePart,
  FranchiseSummary,
} from "@foxytail/contracts";
import type { TitleTarget } from "./catalog.ts";

export type FranchiseFilter = { movieId?: string; seriesId?: string };

export function loadFranchises(api: Api, filter: FranchiseFilter = {}) {
  return allPages((query) => list_franchises(api, { ...filter, ...query }));
}

export function loadFranchise(api: Api, id: string) {
  return get_franchise(api, { id });
}

export type PartState =
  | "watched"
  | "started"
  | "owned"
  | "unavailable"
  | "requested"
  | "upcoming"
  | "missing";

function today() {
  return new Date().toISOString().slice(0, 10);
}

export function partReleased(part: FranchisePart) {
  return Boolean(part.releaseDate && part.releaseDate <= today());
}

export function partState(part: FranchisePart): PartState {
  if (part.movie) {
    if (part.movie.watched) return "watched";
    return part.movie.availableCount > 0 ? "owned" : "unavailable";
  }
  if (part.series) {
    const {
      episodeCount: episode_count,
      watchedCount: watched_count,
      availableCount: available_count,
    } = part.series;
    if (episode_count > 0 && watched_count >= episode_count) return "watched";
    if (watched_count > 0) return "started";
    return available_count > 0 ? "owned" : "unavailable";
  }
  if (part.request) return "requested";
  return partReleased(part) ? "missing" : "upcoming";
}

export function partYear(part: FranchisePart) {
  return part.releaseDate ? Number(part.releaseDate.slice(0, 4)) : (part.movie?.year ?? null);
}

export type OrderedGroup = { label: string | null; parts: FranchisePart[] };

export function orderedGroups(
  detail: FranchiseDetail,
  orderKey: string,
  ownedOnly = false,
): OrderedGroup[] {
  const parts = new Map(detail.parts.map((part) => [part.key, part]));
  const order = detail.orders.find((entry) => entry.key === orderKey) ?? detail.orders[0];
  if (!order) return [];
  return order.groups
    .map((group) => ({
      label: group.label ?? null,
      parts: group.parts
        .map((key) => parts.get(key))
        .filter(
          (part): part is FranchisePart =>
            part !== undefined && (!ownedOnly || Boolean(part.movie || part.series)),
        ),
    }))
    .filter((group) => group.parts.length > 0);
}

export function nextPart(groups: readonly OrderedGroup[]) {
  return groups
    .flatMap((group) => group.parts)
    .find((part) => {
      const state = partState(part);
      return state === "owned" || state === "started";
    });
}

export function partTitle(part: FranchisePart): TitleTarget | null {
  if (part.movie) return { type: "movie", id: part.movie.id };
  return part.series ? { type: "series", id: part.series.id } : null;
}

export function franchiseContinues(summary: FranchiseSummary) {
  return summary.watchedCount < summary.ownedCount;
}

export async function loadNextFranchiseTitle(api: Api, id: string) {
  const next = nextPart(orderedGroups(await loadFranchise(api, id), "release"));
  return next ? partTitle(next) : null;
}

export type FranchiseMedia = "movies" | "series";

export function franchisesWith(list: readonly FranchiseSummary[], media: FranchiseMedia) {
  return list.filter((franchise) =>
    media === "series" ? franchise.seriesCount > 0 : franchise.movieCount > 0,
  );
}

export function franchiseProgress(summary: FranchiseSummary) {
  return summary.partCount ? Math.round((summary.watchedCount / summary.partCount) * 100) : 0;
}

export function franchiseCountLabel(summary: FranchiseSummary) {
  return summary.watchedCount
    ? `${summary.watchedCount} of ${summary.partCount} watched`
    : `${summary.ownedCount} of ${summary.partCount} in library`;
}

export function franchiseDiscoverItem(part: FranchisePart): DiscoverItem {
  return {
    id: part.providerId,
    entity: part.entity,
    kind: part.entity === "movie" ? "movie" : "series",
    title: part.title,
    originalTitle: null,
    creators: [],
    format: null,
    year: partYear(part),
    releaseDate: part.releaseDate ?? null,
    overview: part.overview ?? null,
    rating: null,
    votes: 0,
    poster: part.poster ?? null,
    backdrop: part.backdrop ?? null,
    genres: [],
    originalLanguage: null,
    inLibrary: false,
    request: part.request ?? null,
    libraryLanguages: [],
  };
}
