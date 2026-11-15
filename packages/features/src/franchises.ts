import { franchises_detail, franchises_list, type Api } from "@foxytail/sdk";
import type {
  DiscoverItem,
  FranchiseDetail,
  FranchisePart,
  FranchiseSummary,
} from "@foxytail/contracts";

export type FranchiseFilter = { movie_id?: string; series_id?: string };

export function loadFranchises(api: Api, filter: FranchiseFilter = {}) {
  return franchises_list(api, filter);
}

export function loadFranchise(api: Api, id: string) {
  return franchises_detail(api, { id });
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
  return Boolean(part.release_date && part.release_date <= today());
}

export function partState(part: FranchisePart): PartState {
  if (part.movie) {
    if (part.movie.watched) return "watched";
    return part.movie.available_count > 0 ? "owned" : "unavailable";
  }
  if (part.series) {
    const { episode_count, watched_count, available_count } = part.series;
    if (episode_count > 0 && watched_count >= episode_count) return "watched";
    if (watched_count > 0) return "started";
    return available_count > 0 ? "owned" : "unavailable";
  }
  if (part.request) return "requested";
  return partReleased(part) ? "missing" : "upcoming";
}

export function partYear(part: FranchisePart) {
  return part.release_date ? Number(part.release_date.slice(0, 4)) : (part.movie?.year ?? null);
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

export type FranchiseMedia = "movies" | "series";

export function franchisesWith(list: readonly FranchiseSummary[], media: FranchiseMedia) {
  return list.filter((franchise) =>
    media === "series" ? franchise.series_count > 0 : franchise.movie_count > 0,
  );
}

export function franchiseProgress(summary: FranchiseSummary) {
  return summary.part_count ? Math.round((summary.watched_count / summary.part_count) * 100) : 0;
}

export function franchiseCountLabel(summary: FranchiseSummary) {
  return summary.watched_count
    ? `${summary.watched_count} of ${summary.part_count} watched`
    : `${summary.owned_count} of ${summary.part_count} in library`;
}

export function franchiseDiscoverItem(part: FranchisePart): DiscoverItem {
  return {
    id: part.provider_id,
    entity: part.entity,
    kind: part.entity === "movie" ? "movie" : "series",
    title: part.title,
    original_title: null,
    creators: [],
    format: null,
    year: partYear(part),
    release_date: part.release_date ?? null,
    overview: part.overview ?? null,
    rating: null,
    votes: 0,
    poster: part.poster ?? null,
    backdrop: part.backdrop ?? null,
    genres: [],
    original_language: null,
    in_library: false,
    request: part.request ?? null,
    library_languages: [],
  };
}
