import { useCallback, useEffect, useRef, useState } from "react";
import {
  bookCategoryLabels,
  bookSortLabels,
  defaultBookFilters,
  defaultMovieFilters,
  readRelatedTitleFilter,
  filterValues,
  addedWithinDays,
  ratingThresholds,
  ratingSourceChoices,
  resolutions,
  isSortOrder,
  titleSorts,
  watchStatusLabels,
  type BookFilters,
  type MovieFilters,
  type SeriesFilters,
  type TitleRefinement,
} from "@foxytail/features";
import type {
  BookCategory,
  BookSort,
  MovieSort,
  SortOrder,
  TitleCategory,
  WatchStatus,
} from "@foxytail/contracts";

export const screens = [
  "Home",
  "Movies",
  "Series",
  "Franchises",
  "Discover",
  "Ask AI",
  "Music",
  "Books",
  "YouTube",
  "Collections",
  "Offline",
  "Requests",
  "Downloads",
  "Settings",
] as const;
export type Screen = (typeof screens)[number];

export type Route = { screen: Screen; detail: string | null; search: string };

const segments: Record<Screen, string> = {
  Home: "",
  Movies: "movies",
  Series: "series",
  Franchises: "franchises",
  Discover: "discover",
  "Ask AI": "ask",
  Music: "music",
  Books: "books",
  YouTube: "youtube",
  Collections: "collections",
  Offline: "offline",
  Requests: "requests",
  Downloads: "downloads",
  Settings: "settings",
};

function decode(segment: string | undefined) {
  if (!segment) return null;
  try {
    const value = decodeURIComponent(segment);
    return value.length <= 200 ? value : null;
  } catch {
    return null;
  }
}

export function readRoute({ pathname, search }: { pathname: string; search: string }): Route {
  const [first = "", second] = pathname.split("/").filter(Boolean);
  const screen = screens.find((name) => segments[name] === first.toLowerCase());
  if (!screen) return { screen: "Home", detail: null, search: "" };
  return { screen, detail: screen === "Home" ? null : decode(second), search };
}

export function routeUrl({ screen, detail, search }: Route) {
  const segment = segments[screen];
  const path = segment ? `/${segment}${detail ? `/${encodeURIComponent(detail)}` : ""}` : "/";
  const query = new URLSearchParams(search).toString();
  return `${path}${query ? `?${query}` : ""}`;
}

export function searchString(
  values: Record<string, string | number | boolean | null | readonly string[]>,
) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (Array.isArray(value)) {
      for (const entry of filterValues(value)) params.append(name, entry);
      continue;
    }
    if (value !== "" && value !== null && value !== false) params.set(name, String(value));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

function choice<T extends string>(value: string | null, options: Record<T, unknown>, fallback: T) {
  return value !== null && Object.hasOwn(options, value) ? (value as T) : fallback;
}

function titleOrdering(params: URLSearchParams) {
  const sort = choice<MovieSort>(params.get("sort"), titleSorts, defaultMovieFilters.sort);
  const order = params.get("order");
  return { sort, order: isSortOrder(order) ? order : titleSorts[sort].order };
}

function titleOrderingSearch({ sort, order }: { sort: MovieSort; order: SortOrder }) {
  return {
    sort: sort === defaultMovieFilters.sort ? null : sort,
    order: order === titleSorts[sort].order ? null : order,
  };
}

function status(params: URLSearchParams): WatchStatus | "" {
  return choice<WatchStatus | "">(params.get("status"), { ...watchStatusLabels, "": "" }, "");
}

function text(params: URLSearchParams, name: string) {
  const value = params.get(name)?.trim() ?? "";
  return value.length <= 200 && !/\p{Cc}/u.test(value) ? value : "";
}

export function searchQuery(search: string) {
  return text(new URLSearchParams(search), "q");
}

function resolution(params: URLSearchParams) {
  const value = Number(params.get("resolution"));
  return (resolutions as readonly number[]).includes(value) ? value : null;
}

function refinement(params: URLSearchParams): TitleRefinement {
  const rating = Number(params.get("rating"));
  const added = Number(params.get("added"));
  const runtime = params.get("runtime");
  return {
    anyGenre: params.get("match") === "any",
    excludedGenres: filterValues(params.getAll("without")),
    ratingMin: (ratingThresholds as readonly number[]).includes(rating) ? rating : null,
    ratingSource:
      ratingSourceChoices.find(([source]) => source === params.get("rated"))?.[0] ?? "median",
    runtime: runtime === "short" || runtime === "medium" || runtime === "long" ? runtime : "",
    favorites: params.get("favorites") === "1",
    addedDays: Object.hasOwn(addedWithinDays, added) ? added : null,
  };
}

function refinementSearch(filters: TitleRefinement) {
  return {
    match: filters.anyGenre ? "any" : null,
    without: filters.excludedGenres,
    rating: filters.ratingMin,
    rated: filters.ratingSource === "median" ? null : filters.ratingSource,
    runtime: filters.runtime,
    favorites: filters.favorites ? 1 : null,
    added: filters.addedDays,
  };
}

function category(params: URLSearchParams): TitleCategory | "" {
  const value = params.get("category");
  return value === "anime" || value === "standard" ? value : "";
}

function libraryId(params: URLSearchParams) {
  const library = params.get("library") ?? "";
  return /^[0-9a-f-]{36}$/i.test(library) ? library : "";
}

export function movieFilters(search: string): MovieFilters {
  const params = new URLSearchParams(search);
  const decade = Number(params.get("decade"));
  return {
    ...refinement(params),
    related: readRelatedTitleFilter(params.get("related")),
    category: category(params),
    library: libraryId(params),
    genres: filterValues(params.getAll("genre")),
    tags: filterValues(params.getAll("tag")),
    decade:
      Number.isInteger(decade) && decade >= 1000 && decade <= 9990 && decade % 10 === 0
        ? decade
        : null,
    status: status(params),
    available: params.get("available") === "1",
    resolution: resolution(params),
    ...titleOrdering(params),
  };
}

export function movieSearch(query: string, filters: MovieFilters) {
  return searchString({
    related: filters.related ? JSON.stringify(filters.related) : null,
    q: query.trim(),
    category: filters.category,
    library: filters.library,
    genre: filters.genres,
    tag: filters.tags,
    decade: filters.decade,
    status: filters.status,
    available: filters.available ? 1 : null,
    resolution: filters.resolution,
    ...refinementSearch(filters),
    ...titleOrderingSearch(filters),
  });
}

export function seriesFilters(search: string): SeriesFilters {
  const params = new URLSearchParams(search);
  return {
    ...refinement(params),
    related: readRelatedTitleFilter(params.get("related")),
    category: category(params),
    library: libraryId(params),
    genres: filterValues(params.getAll("genre")),
    tags: filterValues(params.getAll("tag")),
    status: status(params),
    available: params.get("available") === "1",
    resolution: resolution(params),
    ...titleOrdering(params),
  };
}

export function seriesSearch(query: string, filters: SeriesFilters) {
  return searchString({
    related: filters.related ? JSON.stringify(filters.related) : null,
    q: query.trim(),
    category: filters.category,
    library: filters.library,
    genre: filters.genres,
    tag: filters.tags,
    status: filters.status,
    available: filters.available ? 1 : null,
    resolution: filters.resolution,
    ...refinementSearch(filters),
    ...titleOrderingSearch(filters),
  });
}

export function bookFilters(search: string): BookFilters {
  const params = new URLSearchParams(search);
  const year = Number(params.get("year"));
  return {
    category: choice<BookCategory | "">(
      params.get("category"),
      { ...bookCategoryLabels, "": "" },
      "",
    ),
    library: libraryId(params),
    author: text(params, "author"),
    series: text(params, "series"),
    genres: filterValues(params.getAll("genre")),
    language: text(params, "language"),
    year: Number.isInteger(year) && year >= 1 && year <= 9999 ? year : null,
    publisher: text(params, "publisher"),
    status: status(params),
    sort: choice<BookSort>(params.get("sort"), bookSortLabels, defaultBookFilters.sort),
    view: params.get("view") === "series" ? "series" : "titles",
  };
}

export function bookSearch(query: string, filters: BookFilters) {
  return searchString({
    q: query.trim(),
    category: filters.category,
    library: filters.library,
    author: filters.author,
    series: filters.series,
    genre: filters.genres,
    language: filters.language,
    year: filters.year,
    publisher: filters.publisher,
    status: filters.status,
    sort: filters.sort === defaultBookFilters.sort ? null : filters.sort,
    view: filters.view === "series" ? "series" : null,
  });
}

export function readerFile(search: string) {
  const file = new URLSearchParams(search).get("read") ?? "";
  return /^[0-9a-f-]{36}$/i.test(file) ? file : null;
}

export type Navigate = (route: Route, options?: { replace?: boolean }) => void;

export function returnToParentRoute() {
  if (window.history.state?.parent == null) return false;
  window.history.back();
  return true;
}

export function useRouter(enabled: boolean, mayLeave: () => Promise<boolean>) {
  const [route, setRoute] = useState<Route>(() =>
    enabled ? readRoute(window.location) : { screen: "Home", detail: null, search: "" },
  );
  const current = useRef(route);
  current.current = route;
  const leaving = useRef(mayLeave);
  leaving.current = mayLeave;
  const navigate = useCallback<Navigate>(
    (next, { replace = false } = {}) => {
      if (!enabled) {
        setRoute(next);
        return;
      }
      const url = routeUrl(next);
      const parent = replace
        ? (window.history.state?.parent ?? null)
        : `${window.location.pathname}${window.location.search}`;
      if (url !== `${window.location.pathname}${window.location.search}`)
        window.history[replace ? "replaceState" : "pushState"]({ parent }, "", url);
      const [pathname = "/", query] = url.split("?");
      setRoute(readRoute({ pathname, search: query ? `?${query}` : "" }));
    },
    [enabled],
  );
  const back = useCallback(
    (fallback: Route) => {
      const url = routeUrl(fallback);
      if (enabled && window.history.state?.parent === url) window.history.back();
      else navigate(fallback, { replace: true });
    },
    [enabled, navigate],
  );
  useEffect(() => {
    if (!enabled) return;
    const normalized = routeUrl(current.current);
    if (normalized !== `${window.location.pathname}${window.location.search}`)
      window.history.replaceState(window.history.state, "", normalized);
    const restore = () => {
      const next = readRoute(window.location);
      const previous = current.current;
      void leaving.current().then((allowed) => {
        if (allowed) setRoute(next);
        else window.history.pushState({ parent: null }, "", routeUrl(previous));
      });
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, [enabled]);
  return { route, navigate, back };
}
