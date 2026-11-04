import type { MovieSort, SeriesSort, WatchStatus } from "@foxytail/contracts";

export type MovieFilters = {
  library: string;
  genre: string;
  decade: number | null;
  status: WatchStatus | "";
  available: boolean;
  resolution: number | null;
  sort: MovieSort;
};

export type SeriesFilters = {
  library: string;
  genre: string;
  kind: "series" | "anime" | "";
  status: WatchStatus | "";
  available: boolean;
  resolution: number | null;
  sort: SeriesSort;
};

export const defaultMovieFilters: MovieFilters = {
  library: "",
  genre: "",
  decade: null,
  status: "",
  available: false,
  resolution: null,
  sort: "title",
};

export const defaultSeriesFilters: SeriesFilters = {
  library: "",
  genre: "",
  kind: "",
  status: "",
  available: false,
  resolution: null,
  sort: "title",
};

export const watchStatusLabels: Record<WatchStatus, string> = {
  unwatched: "Unwatched",
  in_progress: "In progress",
  watched: "Watched",
};

export const movieSortLabels: Record<MovieSort, string> = {
  title: "A–Z",
  year_desc: "Newest",
  year_asc: "Oldest",
  added: "Recently added",
};

export const seriesSortLabels: Record<SeriesSort, string> = {
  title: "A–Z",
  added: "Recently added",
};

export const resolutions = [4320, 2160, 1440, 1080, 720, 576, 480, 360] as const;

const resolutionNames: Record<number, string> = { 4320: "8K", 2160: "4K" };

export function resolutionLabel(resolution: number) {
  return resolutionNames[resolution] ?? `${resolution}p`;
}

export function decades(years: readonly number[]) {
  return [...new Set(years.map((year) => Math.floor(year / 10) * 10))].sort((a, b) => b - a);
}

export function activeFilterCount(filters: MovieFilters | SeriesFilters) {
  return [
    filters.genre,
    "decade" in filters ? filters.decade !== null : false,
    "kind" in filters ? filters.kind : "",
    filters.status,
    filters.available,
    filters.resolution !== null,
  ].filter(Boolean).length;
}

function filterQuery(values: Record<string, string | number | boolean | null | undefined>): string {
  return Object.entries(values)
    .filter(([, value]) => value !== "" && value !== null && value !== undefined && value !== false)
    .map(([name, value]) => `&${name}=${encodeURIComponent(String(value))}`)
    .join("");
}

export function movieFilterQuery(filters: MovieFilters) {
  return filterQuery({
    library_id: filters.library,
    genre: filters.genre,
    year_min: filters.decade,
    year_max: filters.decade === null ? null : filters.decade + 9,
    status: filters.status,
    available: filters.available,
    resolution: filters.resolution,
    sort: filters.sort === "title" ? null : filters.sort,
  });
}

export function seriesFilterQuery(filters: SeriesFilters) {
  return filterQuery({
    library_id: filters.library,
    genre: filters.genre,
    kind: filters.kind,
    status: filters.status,
    available: filters.available,
    resolution: filters.resolution,
    sort: filters.sort === "title" ? null : filters.sort,
  });
}
