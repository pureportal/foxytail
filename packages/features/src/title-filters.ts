import type {
  MovieSort,
  SeriesSort,
  SortOrder,
  TitleCategory,
  WatchStatus,
} from "@foxytail/contracts";
import type { RelatedTitleFilter } from "./related-titles.ts";

export const titleCategories: readonly TitleCategory[] = ["standard", "anime", "adult"];

export function titleCategory(value: string | null): TitleCategory | "" {
  return titleCategories.find((category) => category === value) ?? "";
}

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
  order: SortOrder;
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
  order: SortOrder;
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
  order: "desc",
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
  order: "desc",
};

export const watchStatusLabels: Record<WatchStatus, string> = {
  unwatched: "Unwatched",
  in_progress: "In progress",
  watched: "Watched",
};

export type SortChoice = {
  label: string;
  order: SortOrder;
  directions: Record<SortOrder, string>;
};

const newestFirst = { desc: "Newest first", asc: "Oldest first" };
const highestFirst = { desc: "Highest first", asc: "Lowest first" };

export const titleSorts: Record<MovieSort & SeriesSort, SortChoice> = {
  added: { label: "Date added", order: "desc", directions: newestFirst },
  title: { label: "Title", order: "asc", directions: { asc: "A–Z", desc: "Z–A" } },
  watched: {
    label: "Last watched",
    order: "desc",
    directions: { desc: "Most recent first", asc: "Least recent first" },
  },
  year: { label: "Release year", order: "desc", directions: newestFirst },
  runtime: {
    label: "Playtime",
    order: "asc",
    directions: { asc: "Shortest first", desc: "Longest first" },
  },
  rating_tmdb: { label: "TMDB rating", order: "desc", directions: highestFirst },
  rating_imdb: { label: "IMDb rating", order: "desc", directions: highestFirst },
  rating_rotten_tomatoes: { label: "Rotten Tomatoes", order: "desc", directions: highestFirst },
  rating_metacritic: { label: "Metacritic", order: "desc", directions: highestFirst },
  rating_median: { label: "Median rating", order: "desc", directions: highestFirst },
  rating_critics: { label: "Critics rating", order: "desc", directions: highestFirst },
  rating_audience: { label: "Audience rating", order: "desc", directions: highestFirst },
};

type TitleOrdering = Pick<MovieFilters, "sort" | "order">;

export function sortedByMatch({ sort, order }: TitleOrdering, query: string) {
  return (
    query.trim() !== "" && sort === defaultMovieFilters.sort && order === defaultMovieFilters.order
  );
}

export function titleSortChoices(ordering: TitleOrdering, query: string) {
  return sortedByMatch(ordering, query)
    ? { ...titleSorts, [ordering.sort]: { ...titleSorts[ordering.sort], label: "Best match" } }
    : titleSorts;
}

function orderingQuery(ordering: TitleOrdering, query: string) {
  return sortedByMatch(ordering, query) ? {} : { sort: ordering.sort, order: ordering.order };
}

export function isSortOrder(value: unknown): value is SortOrder {
  return value === "asc" || value === "desc";
}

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

export function movieFilterQuery(filters: MovieFilters, query = "") {
  return filterQuery({
    related: filters.related ? JSON.stringify(filters.related) : null,
    category: filters.category,
    libraryId: filters.library,
    genres: filters.genres.length ? JSON.stringify(filters.genres) : null,
    tags: filters.tags.length ? JSON.stringify(filters.tags) : null,
    yearMin: filters.decade,
    yearMax: filters.decade === null ? null : filters.decade + 9,
    status: filters.status,
    available: filters.available,
    resolution: filters.resolution,
    refine: refinementQuery(filters, "movie"),
    ...orderingQuery(filters, query),
  });
}

export function seriesFilterQuery(filters: SeriesFilters, query = "") {
  return filterQuery({
    related: filters.related ? JSON.stringify(filters.related) : null,
    category: filters.category,
    libraryId: filters.library,
    genres: filters.genres.length ? JSON.stringify(filters.genres) : null,
    tags: filters.tags.length ? JSON.stringify(filters.tags) : null,
    status: filters.status,
    available: filters.available,
    resolution: filters.resolution,
    refine: refinementQuery(filters, "episode"),
    ...orderingQuery(filters, query),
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
