import { useCallback, useEffect, useRef, useState } from "react";
import {
  bookCategoryLabels,
  bookSortLabels,
  catalogSectionLabels,
  catalogSortLabels,
  defaultBookFilters,
  defaultMovieFilters,
  readRelatedTitleFilter,
  filterValues,
  defaultSeriesFilters,
  movieSortLabels,
  addedWithinDays,
  ratingThresholds,
  resolutions,
  seriesSortLabels,
  watchStatusLabels,
  type BookFilters,
  type MovieFilters,
  type SeriesFilters,
  type TitleRefinement,
} from "@foxytail/features";
import type {
  BookCategory,
  BookSort,
  CatalogSection,
  CatalogSort,
  MovieSort,
  SeriesSort,
  TitleCategory,
  WatchStatus,
} from "@foxytail/contracts";

export const screens = [
  "Library",
  "Movies",
  "Series",
  "Discover",
  "Music",
  "Books",
  "Collections",
  "Offline",
  "Requests",
  "Downloads",
  "Settings",
] as const;
export type Screen = (typeof screens)[number];

export type Route = { screen: Screen; detail: string | null; search: string };

const segments: Record<Screen, string> = {
  Library: "",
  Movies: "movies",
  Series: "series",
  Discover: "discover",
  Music: "music",
  Books: "books",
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
  if (!screen) return { screen: "Library", detail: null, search: "" };
  return { screen, detail: screen === "Library" ? null : decode(second), search };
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

function choice<T extends string>(value: string | null, options: Record<T, string>, fallback: T) {
  return value !== null && Object.hasOwn(options, value) ? (value as T) : fallback;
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

const catalogViews = { all: "", unwatched: "", continue: "", favorites: "" } as const;

export function readCatalogSearch(search: string) {
  const params = new URLSearchParams(search);
  return {
    query: text(params, "q"),
    library: libraryId(params),
    view: choice<keyof typeof catalogViews>(params.get("view"), catalogViews, "all"),
    section: choice<CatalogSection | "">(
      params.get("type"),
      { ...catalogSectionLabels, "": "" },
      "",
    ),
    sort: choice<CatalogSort>(params.get("sort"), catalogSortLabels, "added"),
  };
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
    sort: choice<MovieSort>(params.get("sort"), movieSortLabels, defaultMovieFilters.sort),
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
    sort: filters.sort === defaultMovieFilters.sort ? null : filters.sort,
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
    sort: choice<SeriesSort>(params.get("sort"), seriesSortLabels, defaultSeriesFilters.sort),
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
    sort: filters.sort === defaultSeriesFilters.sort ? null : filters.sort,
  });
}

export function bookFilters(search: string): BookFilters {
  const params = new URLSearchParams(search);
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
    enabled ? readRoute(window.location) : { screen: "Library", detail: null, search: "" },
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
