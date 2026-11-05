import type { MovieSort, SeriesSort, WatchStatus } from "@foxytail/contracts";
import type { RelatedTitleFilter } from "./related-titles.ts";

export type MovieFilters = {
  related: RelatedTitleFilter | null;
  library: string;
  genres: readonly string[];
  tags: readonly string[];
  decade: number | null;
  status: WatchStatus | "";
  available: boolean;
  resolution: number | null;
  sort: MovieSort;
};

export type SeriesFilters = {
  related: RelatedTitleFilter | null;
  library: string;
  genres: readonly string[];
  tags: readonly string[];
  status: WatchStatus | "";
  available: boolean;
  resolution: number | null;
  sort: SeriesSort;
};

export const defaultMovieFilters: MovieFilters = {
  related: null,
  library: "",
  genres: [],
  tags: [],
  decade: null,
  status: "",
  available: false,
  resolution: null,
  sort: "title",
};

export const defaultSeriesFilters: SeriesFilters = {
  related: null,
  library: "",
  genres: [],
  tags: [],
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
  added: "Recently added",
  year_desc: "Year: newest",
  year_asc: "Year: oldest",
  runtime_asc: "Playtime: shortest",
  runtime_desc: "Playtime: longest",
  rating_tmdb: "TMDB rating",
  rating_imdb: "IMDb rating",
  rating_rotten_tomatoes: "Rotten Tomatoes",
  rating_metacritic: "Metacritic",
};

export const seriesSortLabels: Record<SeriesSort, string> = { ...movieSortLabels };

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
    filters.related,
    ...filters.genres,
    ...filters.tags,
    "decade" in filters ? filters.decade !== null : false,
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
    related: filters.related ? JSON.stringify(filters.related) : null,
    library_id: filters.library,
    genres: filters.genres.length ? JSON.stringify(filters.genres) : null,
    tags: filters.tags.length ? JSON.stringify(filters.tags) : null,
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
    related: filters.related ? JSON.stringify(filters.related) : null,
    library_id: filters.library,
    genres: filters.genres.length ? JSON.stringify(filters.genres) : null,
    tags: filters.tags.length ? JSON.stringify(filters.tags) : null,
    status: filters.status,
    available: filters.available,
    resolution: filters.resolution,
    sort: filters.sort === "title" ? null : filters.sort,
  });
}

export function filterValues(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values
    .filter((value) => !/\p{Cc}/u.test(value))
    .map((value) => value.trim())
    .filter((value) => {
      const key = value.toLowerCase();
      if (!value || value.length > 200 || /\p{Cc}/u.test(value) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
}
