import type { MovieSort, SeriesSort, TitleCategory, WatchStatus } from "@foxytail/contracts";
import type { RelatedTitleFilter } from "./related-titles.ts";

export type RuntimeRange = "short" | "medium" | "long";
export type RatingSource = "median" | "critics" | "audience" | "tmdb" | "imdb";

export const ratingSourceChoices: readonly (readonly [RatingSource, string])[] = [
  ["median", "Median"],
  ["critics", "Critics"],
  ["audience", "Audience"],
  ["tmdb", "TMDB"],
  ["imdb", "IMDb"],
];

export type TitleRefinement = {
  anyGenre: boolean;
  excludedGenres: readonly string[];
  ratingMin: number | null;
  ratingSource: RatingSource;
  runtime: RuntimeRange | "";
  favorites: boolean;
  addedDays: number | null;
};

export type MovieFilters = TitleRefinement & {
  related: RelatedTitleFilter | null;
  category: TitleCategory | "";
  library: string;
  genres: readonly string[];
  tags: readonly string[];
  decade: number | null;
  status: WatchStatus | "";
  available: boolean;
  resolution: number | null;
  sort: MovieSort;
};

export type SeriesFilters = TitleRefinement & {
  related: RelatedTitleFilter | null;
  category: TitleCategory | "";
  library: string;
  genres: readonly string[];
  tags: readonly string[];
  status: WatchStatus | "";
  available: boolean;
  resolution: number | null;
  sort: SeriesSort;
};

export const defaultRefinement: TitleRefinement = {
  anyGenre: false,
  excludedGenres: [],
  ratingMin: null,
  ratingSource: "median",
  runtime: "",
  favorites: false,
  addedDays: null,
};

export const defaultMovieFilters: MovieFilters = {
  ...defaultRefinement,
  related: null,
  category: "",
  library: "",
  genres: [],
  tags: [],
  decade: null,
  status: "",
  available: false,
  resolution: null,
  sort: "added",
};

export const defaultSeriesFilters: SeriesFilters = {
  ...defaultRefinement,
  related: null,
  category: "",
  library: "",
  genres: [],
  tags: [],
  status: "",
  available: false,
  resolution: null,
  sort: "added",
};

export const watchStatusLabels: Record<WatchStatus, string> = {
  unwatched: "Unwatched",
  in_progress: "In progress",
  watched: "Watched",
};

export const movieSortLabels: Record<MovieSort, string> = {
  title: "A–Z",
  added: "Recently added",
  added_asc: "Oldest added",
  watched_recent: "Recently watched",
  year_desc: "Year: newest",
  year_asc: "Year: oldest",
  runtime_asc: "Playtime: shortest",
  runtime_desc: "Playtime: longest",
  rating_tmdb: "TMDB rating",
  rating_imdb: "IMDb rating",
  rating_rotten_tomatoes: "Rotten Tomatoes",
  rating_metacritic: "Metacritic",
  rating_median: "Median rating",
  rating_critics: "Critics rating",
  rating_audience: "Audience rating",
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

export const ratingThresholds = [5, 6, 7, 7.5, 8] as const;

export const addedWithinDays: Record<number, string> = {
  7: "Past week",
  30: "Past month",
  90: "Past 3 months",
  365: "Past year",
};

const runtimeMinutes: Record<
  "movie" | "episode",
  Record<RuntimeRange, [number | null, number | null]>
> = {
  movie: { short: [null, 90], medium: [90, 150], long: [150, null] },
  episode: { short: [null, 25], medium: [25, 50], long: [50, null] },
};

export const runtimeLabels: Record<"movie" | "episode", Record<RuntimeRange, string>> = {
  movie: { short: "Under 90 min", medium: "90 min – 2½ h", long: "Over 2½ h" },
  episode: {
    short: "Episodes under 25 min",
    medium: "Episodes 25–50 min",
    long: "Episodes over 50 min",
  },
};

export function activeFilterCount(filters: MovieFilters | SeriesFilters) {
  return [
    filters.related,
    filters.library,
    ...filters.genres,
    ...filters.tags,
    ...filters.excludedGenres,
    "decade" in filters ? filters.decade !== null : false,
    filters.status,
    filters.available,
    filters.resolution !== null,
    filters.ratingMin !== null,
    filters.runtime,
    filters.favorites,
    filters.addedDays !== null,
  ].filter(Boolean).length;
}

function refinementQuery(filters: TitleRefinement, unit: "movie" | "episode") {
  const [runtimeMin, runtimeMax] = filters.runtime
    ? runtimeMinutes[unit][filters.runtime]
    : [null, null];
  const refinement = Object.fromEntries(
    Object.entries({
      any_genre: filters.anyGenre || null,
      exclude_genres: filters.excludedGenres.length ? filters.excludedGenres : null,
      rating_min: filters.ratingMin,
      rating_source:
        filters.ratingMin !== null && filters.ratingSource !== "median"
          ? filters.ratingSource
          : null,
      runtime_min: runtimeMin,
      runtime_max: runtimeMax,
      favorites: filters.favorites || null,
      added_days: filters.addedDays,
    }).filter(([, value]) => value !== null),
  );
  return Object.keys(refinement).length ? JSON.stringify(refinement) : null;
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
    category: filters.category,
    library_id: filters.library,
    genres: filters.genres.length ? JSON.stringify(filters.genres) : null,
    tags: filters.tags.length ? JSON.stringify(filters.tags) : null,
    year_min: filters.decade,
    year_max: filters.decade === null ? null : filters.decade + 9,
    status: filters.status,
    available: filters.available,
    resolution: filters.resolution,
    refine: refinementQuery(filters, "movie"),
    sort: filters.sort === "title" ? null : filters.sort,
  });
}

export function seriesFilterQuery(filters: SeriesFilters) {
  return filterQuery({
    related: filters.related ? JSON.stringify(filters.related) : null,
    category: filters.category,
    library_id: filters.library,
    genres: filters.genres.length ? JSON.stringify(filters.genres) : null,
    tags: filters.tags.length ? JSON.stringify(filters.tags) : null,
    status: filters.status,
    available: filters.available,
    resolution: filters.resolution,
    refine: refinementQuery(filters, "episode"),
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
