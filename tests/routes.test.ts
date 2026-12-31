import assert from "node:assert/strict";
import test from "node:test";
import {
  movieFilters,
  movieSearch,
  musicDetail,
  musicDetailPath,
  readRoute,
  routeUrl,
  searchQuery,
  seriesFilters,
  seriesSearch,
} from "../apps/web/src/routes.ts";
import { defaultRefinement } from "../packages/features/src/title-filters.ts";

test("related title filters survive navigation and reject malformed values", () => {
  for (const [read, roundTrip] of [
    [movieFilters, (search: string) => movieSearch("", movieFilters(search))],
    [seriesFilters, (search: string) => seriesSearch("", seriesFilters(search))],
  ] as const) {
    for (const related of [
      { field: "networks", value: "A & B, 日本語" },
      { field: "studios", value: "Studio 100%" },
      { field: "collection", value: "Collection ".repeat(27).trim() },
    ]) {
      const search = `?related=${encodeURIComponent(JSON.stringify(related))}`;
      const filters = read(search);
      assert.deepEqual(filters.related, related);
      assert.deepEqual(read(roundTrip(search)), filters);
    }
    for (const related of [
      null,
      [],
      { field: "__proto__", value: "name" },
      { field: "cast", value: "name" },
      { field: "studios", value: " " },
      { field: "studios", value: "bad\nname" },
      { field: "studios", value: "a".repeat(301) },
    ])
      assert.equal(read(`?related=${encodeURIComponent(JSON.stringify(related))}`).related, null);
  }
});

test("paths map to screens, details and settings pages", () => {
  assert.deepEqual(readRoute({ pathname: "/", search: "" }), {
    screen: "Home",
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

test("people have their own page and Coming up its own address", () => {
  assert.equal(
    routeUrl({ screen: "People", detail: "Lupita Nyong'o", search: "" }),
    "/people/Lupita%20Nyong'o",
  );
  assert.deepEqual(readRoute({ pathname: "/people/Lupita%20Nyong'o", search: "" }), {
    screen: "People",
    detail: "Lupita Nyong'o",
    search: "",
  });
  assert.equal(readRoute({ pathname: "/coming-up", search: "" }).screen, "Coming up");
});

test("unknown paths, home details and malformed segments are dropped", () => {
  assert.deepEqual(readRoute({ pathname: "/nowhere", search: "?q=x" }), {
    screen: "Home",
    detail: null,
    search: "",
  });
  assert.equal(readRoute({ pathname: "/movies/%E0%A4%A", search: "" }).detail, null);
  assert.equal(readRoute({ pathname: `/series/${"a".repeat(201)}`, search: "" }).detail, null);
});

test("route URLs encode details and normalize queries", () => {
  assert.equal(routeUrl({ screen: "Home", detail: "ignored", search: "" }), "/");
  assert.equal(
    routeUrl({ screen: "Movies", detail: "a b/c", search: "?q=night+sky" }),
    "/movies/a%20b%2Fc?q=night+sky",
  );
  assert.equal(routeUrl({ screen: "Series", detail: null, search: "?" }), "/series");
});

test("albums and playlists have their own address below Music", () => {
  const id = "01890000-0000-7000-8000-000000000001";
  for (const kind of ["album", "playlist"] as const)
    assert.deepEqual(musicDetail(musicDetailPath({ kind, id })), { kind, id });
  for (const detail of [null, id, `track-${id}`, "album-"]) assert.equal(musicDetail(detail), null);
});

test("movie filters round-trip and reject invalid values", () => {
  const filters = movieFilters(
    "?genre=Science%20Fiction&decade=1990&status=watched&available=1&resolution=2160",
  );
  assert.deepEqual(filters, {
    ...defaultRefinement,
    related: null,
    category: "",
    library: "",
    genres: ["Science Fiction"],
    tags: [],
    decade: 1990,
    status: "watched",
    available: true,
    resolution: 2160,
    sort: "added",
    order: "desc",
  });
  assert.equal(
    movieSearch(" night ", filters),
    "?q=night&genre=Science+Fiction&decade=1990&status=watched&available=1&resolution=2160",
  );
  assert.deepEqual(
    movieFilters("?decade=1995&status=bogus&sort=__proto__&available=true&resolution=1000"),
    {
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
    },
  );
  assert.equal(searchQuery("?q=%07bell"), "");
  assert.equal(searchQuery(`?q=${"x".repeat(201)}`), "");
});

test("series filters ignore the removed kind filter and accept only known sorts", () => {
  assert.deepEqual(seriesFilters("?kind=anime&sort=added"), {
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
  });
  assert.equal(seriesFilters("?sort=unknown").sort, "added");
  assert.equal(seriesSearch("", seriesFilters("?kind=anime")), "");
});

test("anime and standard categories round-trip for movies and series", () => {
  assert.equal(movieFilters("?category=anime").category, "anime");
  assert.equal(movieSearch("", movieFilters("?category=standard")), "?category=standard");
  assert.equal(seriesSearch("", seriesFilters("?category=anime")), "?category=anime");
  assert.equal(seriesFilters("?category=cartoon").category, "");
});

test("refinements round-trip through addresses and reject unknown values", () => {
  const search =
    "?genre=Drama&genre=Comedy&match=any&without=Horror&rating=7.5&runtime=long&favorites=1&added=30";
  const filters = movieFilters(search);
  assert.deepEqual(
    {
      anyGenre: filters.anyGenre,
      excludedGenres: filters.excludedGenres,
      ratingMin: filters.ratingMin,
      runtime: filters.runtime,
      favorites: filters.favorites,
      addedDays: filters.addedDays,
    },
    {
      anyGenre: true,
      excludedGenres: ["Horror"],
      ratingMin: 7.5,
      runtime: "long",
      favorites: true,
      addedDays: 30,
    },
  );
  assert.equal(movieSearch("", filters), search);
  const rejected = seriesFilters("?match=some&rating=9.9&runtime=forever&added=2&favorites=yes");
  assert.deepEqual(
    {
      anyGenre: rejected.anyGenre,
      ratingMin: rejected.ratingMin,
      runtime: rejected.runtime,
      addedDays: rejected.addedDays,
      favorites: rejected.favorites,
    },
    { anyGenre: false, ratingMin: null, runtime: "", addedDays: null, favorites: false },
  );
});

test("tag searches survive movie and series URLs and reject invalid tags", () => {
  const search = "?tag=space+%26+time&genre=Drama";
  const expected = "?q=night&genre=Drama&tag=space+%26+time";
  assert.equal(movieSearch("night", movieFilters(search)), expected);
  assert.equal(seriesSearch("night", seriesFilters(search)), expected);
  for (const read of [movieFilters, seriesFilters]) {
    const filters = read(search);
    assert.deepEqual(filters.tags, ["space & time"]);
    assert.deepEqual(read("?tag=%07bell").tags, []);
    assert.deepEqual(read(`?tag=${"x".repeat(201)}`).tags, []);
    assert.deepEqual(read("?tag=%20%20").tags, []);
  }
});

test("multiple selections round-trip punctuation and deduplicate case-insensitively", () => {
  const params = new URLSearchParams();
  for (const value of [
    "Space & Time",
    "space & time",
    "a,b",
    "日本語",
    "  ",
    "bad\n",
    "x".repeat(201),
  ])
    params.append("tag", value);
  for (const value of ["Drama", "Romance", "drama"]) params.append("genre", value);
  for (const read of [movieFilters, seriesFilters]) {
    const filters = read(params.toString());
    assert.deepEqual(filters.tags, ["Space & Time", "a,b", "日本語"]);
    assert.deepEqual(filters.genres, ["Drama", "Romance"]);
  }
  const filters = movieFilters(params.toString());
  assert.deepEqual(movieFilters(movieSearch("", filters)), filters);
  assert.equal(
    movieFilters(Array.from({ length: 11 }, (_, i) => `tag=t${i}`).join("&")).tags.length,
    10,
  );
});
