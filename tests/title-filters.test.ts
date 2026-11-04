import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import {
  activeFilterCount,
  decades,
  defaultMovieFilters,
  defaultSeriesFilters,
  movieFilterQuery,
  resolutionLabel,
  seriesFilterQuery,
} from "../packages/features/src/title-filters.ts";
import { Movies } from "../packages/features/src/movies.ts";
import { TelevisionLibrary } from "../packages/features/src/television-library.ts";

function api(request: (path: string) => Promise<unknown>): Api {
  const value = { request, sessionClient: () => value };
  return value as unknown as Api;
}

test("decades group years newest first without duplicates", () => {
  assert.deepEqual(decades([1999, 1991, 2004, 2009, 1970]), [2000, 1990, 1970]);
  assert.deepEqual(decades([]), []);
});

test("default filters add no query parameters", () => {
  assert.equal(movieFilterQuery(defaultMovieFilters), "");
  assert.equal(seriesFilterQuery(defaultSeriesFilters), "");
  assert.equal(activeFilterCount(defaultMovieFilters), 0);
  assert.equal(activeFilterCount(defaultSeriesFilters), 0);
});

test("movie filters translate decades into an inclusive year range and encode values", () => {
  const filters = {
    library: "",
    genre: "Science & Fiction",
    decade: 1990,
    status: "in_progress",
    available: true,
    resolution: 2160,
    sort: "year_desc",
  } as const;
  assert.equal(
    movieFilterQuery(filters),
    "&genre=Science%20%26%20Fiction&year_min=1990&year_max=1999&status=in_progress&available=true&resolution=2160&sort=year_desc",
  );
  assert.equal(activeFilterCount(filters), 5);
});

test("resolution buckets have short labels", () => {
  assert.deepEqual([4320, 2160, 1440, 1080, 720, 576, 480, 360].map(resolutionLabel), [
    "8K",
    "4K",
    "1440p",
    "1080p",
    "720p",
    "576p",
    "480p",
    "360p",
  ]);
});

test("series filters include kind and ignore the default sort", () => {
  const filters = {
    ...defaultSeriesFilters,
    kind: "anime",
    status: "watched",
    resolution: 720,
  } as const;
  assert.equal(seriesFilterQuery(filters), "&kind=anime&status=watched&resolution=720");
  assert.equal(activeFilterCount(filters), 3);
});

test("movie paging keeps the active filters", async () => {
  const paths: string[] = [];
  const model = new Movies(
    api(async (path) => {
      paths.push(path);
      return path.includes("cursor=")
        ? { items: [], next_cursor: null }
        : { items: [], next_cursor: "next" };
    }),
  );
  await model.refresh("night", { ...defaultMovieFilters, genre: "Drama", sort: "added" });
  await model.more("movies");
  assert.deepEqual(paths, [
    "/api/v1/movies?query=night&genre=Drama&sort=added",
    "/api/v1/movies?query=night&genre=Drama&sort=added&cursor=next",
  ]);
  assert.deepEqual(model.getSnapshot().filters, {
    ...defaultMovieFilters,
    genre: "Drama",
    sort: "added",
  });
});

test("series refresh keeps loaded facets and applies filters", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    api(async (path) => {
      paths.push(path);
      if (path.endsWith("/facets"))
        return { genres: ["Mystery"], kinds: ["series"], unavailable: true };
      return { items: [], next_cursor: null };
    }),
    false,
  );
  await model.loadFacets();
  await model.refresh("", { ...defaultSeriesFilters, available: true });
  assert.equal(paths.at(-1), "/api/v1/television/series?query=&available=true");
  assert.deepEqual(model.getSnapshot().facets, {
    genres: ["Mystery"],
    kinds: ["series"],
    unavailable: true,
  });
});
