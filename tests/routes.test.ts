import assert from "node:assert/strict";
import test from "node:test";
import {
  movieFilters,
  movieSearch,
  readCatalogSearch,
  readRoute,
  routeUrl,
  searchQuery,
  seriesFilters,
  seriesSearch,
} from "../apps/web/src/routes.ts";

test("paths map to screens, details and settings pages", () => {
  assert.deepEqual(readRoute({ pathname: "/", search: "" }), {
    screen: "Library",
    detail: null,
    search: "",
  });
  assert.deepEqual(readRoute({ pathname: "/movies/abc", search: "?genre=Drama" }), {
    screen: "Movies",
    detail: "abc",
    search: "?genre=Drama",
  });
  assert.deepEqual(readRoute({ pathname: "/Settings/devices/extra", search: "" }), {
    screen: "Settings",
    detail: "devices",
    search: "",
  });
});

test("unknown paths, library details and malformed segments are dropped", () => {
  assert.deepEqual(readRoute({ pathname: "/nowhere", search: "?q=x" }), {
    screen: "Library",
    detail: null,
    search: "",
  });
  assert.equal(readRoute({ pathname: "/movies/%E0%A4%A", search: "" }).detail, null);
  assert.equal(readRoute({ pathname: `/series/${"a".repeat(201)}`, search: "" }).detail, null);
});

test("route URLs encode details and normalize queries", () => {
  assert.equal(routeUrl({ screen: "Library", detail: "ignored", search: "" }), "/");
  assert.equal(
    routeUrl({ screen: "Movies", detail: "a b/c", search: "?q=night+sky" }),
    "/movies/a%20b%2Fc?q=night+sky",
  );
  assert.equal(routeUrl({ screen: "Series", detail: null, search: "?" }), "/series");
});

test("movie filters round-trip and reject invalid values", () => {
  const filters = movieFilters(
    "?genre=Science%20Fiction&decade=1990&status=watched&available=1&resolution=2160",
  );
  assert.deepEqual(filters, {
    library: "",
    genre: "Science Fiction",
    decade: 1990,
    status: "watched",
    available: true,
    resolution: 2160,
    sort: "title",
  });
  assert.equal(
    movieSearch(" night ", filters),
    "?q=night&genre=Science+Fiction&decade=1990&status=watched&available=1&resolution=2160",
  );
  assert.deepEqual(
    movieFilters("?decade=1995&status=bogus&sort=__proto__&available=true&resolution=1000"),
    {
      library: "",
      genre: "",
      decade: null,
      status: "",
      available: false,
      resolution: null,
      sort: "title",
    },
  );
  assert.equal(searchQuery("?q=%07bell"), "");
  assert.equal(searchQuery(`?q=${"x".repeat(201)}`), "");
});

test("series filters accept only known kinds and sorts", () => {
  assert.deepEqual(seriesFilters("?kind=anime&sort=added"), {
    library: "",
    genre: "",
    kind: "anime",
    status: "",
    available: false,
    resolution: null,
    sort: "added",
  });
  assert.equal(seriesFilters("?kind=movie").kind, "");
  assert.equal(seriesSearch("", seriesFilters("?kind=anime")), "?kind=anime");
});

test("library search state ignores invalid identifiers and views", () => {
  assert.deepEqual(
    readCatalogSearch(
      "?q=jazz&library=0f8fad5b-d9cb-469f-a165-70867728950e&view=favorites&type=music",
    ),
    {
      query: "jazz",
      library: "0f8fad5b-d9cb-469f-a165-70867728950e",
      view: "favorites",
      kind: "music",
    },
  );
  assert.deepEqual(readCatalogSearch("?library=../../etc&view=all-time&type=books"), {
    query: "",
    library: "",
    view: "all",
    kind: "",
  });
});
