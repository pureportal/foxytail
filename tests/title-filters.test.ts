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
  titleSortChoices,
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

test("default filters only request recently added titles", () => {
  assert.equal(movieFilterQuery(defaultMovieFilters), "&sort=added&order=desc");
  assert.equal(seriesFilterQuery(defaultSeriesFilters), "&sort=added&order=desc");
  assert.equal(activeFilterCount(defaultMovieFilters), 0);
  assert.equal(activeFilterCount(defaultSeriesFilters), 0);
});

test("related filters are included in movie and series pagination", async () => {
  const related = { field: "studios", value: "A & B, 日本語" } as const;
  for (const kind of ["movie", "series"]) {
    const paths: string[] = [];
    const client = api(async (path) => {
      paths.push(path);
      return { items: [], nextCursor: path.includes("cursor=") ? null : "next" };
    });
    if (kind === "movie") {
      const model = new Movies(client);
      await model.refresh("", { ...defaultMovieFilters, related });
      await model.more("movies");
    } else {
      const model = new TelevisionLibrary(client, false);
      await model.refresh("", { ...defaultSeriesFilters, related });
      await model.moreSeries();
    }
    assert.equal(paths.length, 2);
    for (const path of paths) {
      assert.deepEqual(
        JSON.parse(new URL(path, "http://localhost").searchParams.get("related")!),
        related,
      );
    }
    assert.equal(new URL(paths[1]!, "http://localhost").searchParams.get("cursor"), "next");
  }
  assert.equal(activeFilterCount({ ...defaultMovieFilters, related }), 1);
});

test("multiple tags and genres stay separate in API queries", () => {
  const values = { genres: ["Drama", "Romance"], tags: ["a,b", "space & time"] };
  for (const query of [
    movieFilterQuery({ ...defaultMovieFilters, ...values }),
    seriesFilterQuery({ ...defaultSeriesFilters, ...values }),
  ]) {
    const params = new URLSearchParams(query);
    assert.deepEqual(JSON.parse(params.get("genres")!), values.genres);
    assert.deepEqual(JSON.parse(params.get("tags")!), values.tags);
  }
  assert.equal(activeFilterCount({ ...defaultMovieFilters, ...values }), 4);
});

test("movie filters translate decades into an inclusive year range and encode values", () => {
  const filters = {
    ...defaultMovieFilters,
    related: null,
    library: "",
    genres: ["Science & Fiction"],
    tags: ["space & time"],
    decade: 1990,
    status: "in_progress",
    available: true,
    resolution: 2160,
    sort: "year",
    order: "asc",
  } as const;
  assert.equal(
    movieFilterQuery(filters),
    "&genres=%5B%22Science%20%26%20Fiction%22%5D&tags=%5B%22space%20%26%20time%22%5D&yearMin=1990&yearMax=1999&status=in_progress&available=true&resolution=2160&sort=year&order=asc",
  );
  assert.equal(activeFilterCount(filters), 6);
});

test("refinements combine into one bounded request parameter", () => {
  const movies = {
    ...defaultMovieFilters,
    genres: ["Drama", "Comedy"],
    anyGenre: true,
    excludedGenres: ["Horror"],
    ratingMin: 7.5,
    runtime: "short",
    favorites: true,
    addedDays: 30,
  } as const;
  const movieParams = new URLSearchParams(movieFilterQuery(movies));
  assert.deepEqual(JSON.parse(movieParams.get("refine")!), {
    any_genre: true,
    exclude_genres: ["Horror"],
    rating_min: 7.5,
    runtime_max: 90,
    favorites: true,
    added_days: 30,
  });
  assert.equal(activeFilterCount(movies), 7);
  const series = { ...defaultSeriesFilters, runtime: "long" } as const;
  assert.deepEqual(JSON.parse(new URLSearchParams(seriesFilterQuery(series)).get("refine")!), {
    runtime_min: 50,
  });
  assert.equal(new URLSearchParams(movieFilterQuery(defaultMovieFilters)).get("refine"), null);
  const critics = { ...defaultMovieFilters, ratingMin: 8, ratingSource: "critics" } as const;
  assert.deepEqual(JSON.parse(new URLSearchParams(movieFilterQuery(critics)).get("refine")!), {
    rating_min: 8,
    rating_source: "critics",
  });
  assert.equal(
    new URLSearchParams(movieFilterQuery({ ...defaultMovieFilters, ratingSource: "critics" })).get(
      "refine",
    ),
    null,
  );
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

test("series filters scope by library", () => {
  const filters = {
    ...defaultSeriesFilters,
    library: "series-library",
    status: "watched",
    resolution: 720,
  } as const;
  assert.equal(
    seriesFilterQuery(filters),
    "&libraryId=series-library&status=watched&resolution=720&sort=added&order=desc",
  );
  assert.equal(
    seriesFilterQuery({ ...filters, category: "anime" }),
    "&category=anime&libraryId=series-library&status=watched&resolution=720&sort=added&order=desc",
  );
  assert.equal(activeFilterCount(filters), 3);
  assert.equal(activeFilterCount({ ...filters, category: "anime" }), 3);
});

test("searching sorts by the best match until another order is chosen", () => {
  assert.equal(movieFilterQuery(defaultMovieFilters, "night"), "");
  assert.equal(titleSortChoices(defaultMovieFilters, "night").added?.label, "Best match");
  assert.notEqual(titleSortChoices(defaultMovieFilters, " ").added?.label, "Best match");
  const byTitle = { ...defaultMovieFilters, sort: "title", order: "asc" } as const;
  assert.equal(movieFilterQuery(byTitle, "night"), "&sort=title&order=asc");
});

test("movie paging keeps the active filters", async () => {
  const paths: string[] = [];
  const model = new Movies(
    api(async (path) => {
      paths.push(path);
      return path.includes("cursor=")
        ? { items: [], nextCursor: null }
        : { items: [], nextCursor: "next" };
    }),
  );
  await model.refresh("night", {
    ...defaultMovieFilters,
    genres: ["Drama", "Romance"],
    tags: ["space & time", "dance"],
    sort: "added",
  });
  await model.more("movies");
  assert.deepEqual(paths, [
    "/api/v1/movies?query=night&genres=%5B%22Drama%22%2C%22Romance%22%5D&tags=%5B%22space%20%26%20time%22%2C%22dance%22%5D",
    "/api/v1/movies?query=night&genres=%5B%22Drama%22%2C%22Romance%22%5D&tags=%5B%22space%20%26%20time%22%2C%22dance%22%5D&cursor=next",
  ]);
  assert.deepEqual(model.getSnapshot().filters, {
    ...defaultMovieFilters,
    genres: ["Drama", "Romance"],
    tags: ["space & time", "dance"],
    sort: "added",
  });
});

test("series paging keeps the selected tag and clearing it resets the cursor", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    api(async (path) => {
      paths.push(path);
      return { items: [], nextCursor: path.includes("cursor=") ? null : "next" };
    }),
    false,
  );
  await model.refresh("", { ...defaultSeriesFilters, tags: ["space & time", "dance"] });
  await model.moreSeries();
  await model.refresh("", defaultSeriesFilters);
  assert.deepEqual(paths, [
    "/api/v1/series?query=&tags=%5B%22space%20%26%20time%22%2C%22dance%22%5D&sort=added&order=desc",
    "/api/v1/series?query=&tags=%5B%22space%20%26%20time%22%2C%22dance%22%5D&sort=added&order=desc&cursor=next",
    "/api/v1/series?query=&sort=added&order=desc",
  ]);
});

test("series refresh keeps loaded facets and applies filters", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    api(async (path) => {
      paths.push(path);
      if (path.endsWith("/facets"))
        return { genres: ["Mystery"], kinds: ["series"], unavailable: true };
      return { items: [], nextCursor: null };
    }),
    false,
  );
  await model.loadFacets();
  await model.refresh("", { ...defaultSeriesFilters, available: true });
  assert.equal(paths.at(-1), "/api/v1/series?query=&available=true&sort=added&order=desc");
  assert.deepEqual(model.getSnapshot().facets, {
    genres: ["Mystery"],
    kinds: ["series"],
    unavailable: true,
  });
});
