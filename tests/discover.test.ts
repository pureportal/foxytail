import assert from "node:assert/strict";
import { test } from "node:test";
import type { DiscoverItem, Integration, Library } from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";
import {
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverFiltersFor,
  discoverListsFor,
  discoverPagePath,
  discoverRequestKind,
  discoverTab,
  discoverVariants,
  bookRequestLanguages,
  discoverScopes,
  requestDiscoverTitle,
} from "../packages/features/src/discover.ts";
import { discoverReference } from "../packages/features/src/discover-title.ts";

const json = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});

const library = (changes: Partial<Library>) =>
  ({
    id: "library",
    name: "Media",
    kinds: ["movie"],
    available: true,
    protected: false,
    ...changes,
  }) as Library;

const integration = (kind: string, changes: Partial<Integration> = {}) =>
  ({ id: kind, kind, enabled: true, ...changes }) as Integration;

const title = { id: "603", entity: "movie", kind: "movie", title: "Title" } as DiscoverItem;

test("discover pages search before listing and keep filters", () => {
  const search = {
    kind: "series",
    category: "book",
    query: "",
    genre: "18",
    year: "",
    sort: "rating",
    language: "",
    keyword: "",
    locales: ["de-DE", "en-US"],
  } as const;
  assert.equal(
    discoverPagePath(search, "c2", "trending"),
    "/api/v1/featured-titles?kind=series&cursor=c2&list=trending&genre=18&sort=rating",
  );
  assert.equal(
    discoverPagePath({ ...search, query: " dune " }, null, "trending"),
    "/api/v1/featured-titles?kind=series&query=dune&locales=de-DE%2Cen-US&genre=18&sort=rating",
  );
  assert.equal(
    discoverPagePath({ ...search, kind: "books", category: "manga", language: "ja" }, null, "new"),
    "/api/v1/featured-titles?kind=books&category=manga&list=new&genre=18&sort=rating",
  );
  assert.equal(
    discoverPagePath({ ...search, kind: "music" }, "c3", "upcoming"),
    "/api/v1/featured-titles?kind=music&cursor=c3&list=upcoming",
  );
  assert.equal(
    discoverPagePath({ ...search, kind: "music", query: "dune" }, null, null),
    "/api/v1/featured-titles?kind=music&query=dune",
  );
  assert.deepEqual(
    discoverReference({
      kind: "books",
      item: { ...title, id: "30664", entity: "manga", kind: "manga" },
      integration: "",
    }),
    { kind: "books", id: "30664", category: "manga" },
  );
});

test("each kind offers the lists and filters its provider supports", () => {
  const lists = (kind: Parameters<typeof discoverListsFor>[0], category?: "book" | "manga") =>
    discoverListsFor(kind, category).map(([list]) => list);
  assert.deepEqual(lists("movie"), ["trending", "popular", "new", "upcoming", "top_rated"]);
  assert.deepEqual(lists("adult"), ["popular", "new", "top_rated"]);
  assert.deepEqual(lists("hentai"), ["popular", "new", "upcoming", "top_rated"]);
  assert.deepEqual(lists("books"), ["trending", "popular", "new", "top_rated"]);
  assert.deepEqual(lists("books", "manga"), [
    "trending",
    "popular",
    "new",
    "upcoming",
    "top_rated",
  ]);
  assert.deepEqual(
    discoverListsFor("music").map(([, label]) => label),
    [
      "Trending this week",
      "Popular this year",
      "New releases",
      "Coming soon",
      "All-time favorites",
    ],
  );
  assert.deepEqual(discoverFiltersFor("books", "manga"), {
    genre: true,
    year: true,
    language: false,
    sort: true,
  });
  assert.equal(discoverFiltersFor("books").language, true);
  assert.equal(discoverFiltersFor("music").genre, false);
});

test("discover scopes request titles, seasons or a single episode", () => {
  assert.deepEqual(discoverScopes([], ""), [{ type: "title" }]);
  assert.deepEqual(discoverScopes([1, 3], ""), [
    { type: "season", season: 1 },
    { type: "season", season: 3 },
  ]);
  assert.deepEqual(discoverScopes([2], "5"), [{ type: "episode", season: 2, episode: 5 }]);
});

test("automatic downloads need an indexer and a library", () => {
  const libraries = [library({}), library({ id: "private", protected: true })];
  const ready = discoverAcquisition("movie", title, libraries, [integration("newznab")]);
  assert.equal(ready.automatic, true);
  assert.equal(ready.missing, null);
  assert.deepEqual(
    discoverAcquisition("adult", title, libraries, [integration("newznab")]).libraries.map(
      (entry) => entry.id,
    ),
    ["library", "private"],
  );
  const missing = discoverAcquisition("movie", title, libraries, [
    integration("newznab", { enabled: false }),
  ]);
  assert.equal(missing.automatic, false);
  assert.equal(
    discoverAcquisitionHint("movie", title, missing.missing!),
    "Add an indexer to download automatically.",
  );
  const hentai = discoverAcquisition(
    "hentai",
    title,
    [library({ kinds: ["anime"] })],
    [integration("newznab")],
  );
  assert.equal(hentai.missing, null);
  assert.equal(
    discoverAcquisitionHint("hentai", title, "library"),
    "Allow downloads into an anime library first.",
  );
  const manga = { ...title, entity: "manga", kind: "manga" };
  assert.deepEqual(
    discoverAcquisition("books", manga, [library({ kinds: ["manga"] })], [integration("newznab")])
      .missing,
    null,
  );
  assert.equal(
    discoverAcquisitionHint("books", manga, "library"),
    "Allow downloads into a manga library first.",
  );
});

test("requesting a discover title monitors each scope and starts automatic search", async () => {
  const calls: { url: string; method: string; body: unknown }[] = [];
  let operations = 0;
  const api = new Api("", null, async (url, options) => {
    const body = options.body ? JSON.parse(String(options.body)) : null;
    calls.push({ url, method: options.method ?? "GET", body });
    if (url === "/api/v1/requests/from-provider") return json({ id: `operation-${++operations}` });
    if (url.startsWith("/api/v1/jobs/"))
      return json({
        id: url.split("/").at(-1),
        status: "completed",
        result: { type: "request", request: { id: `request-${url.at(-1)}`, status: "monitoring" } },
      });
    if (url.endsWith("/search-monitor") && options.method === "PUT") return json({});
    if (url.endsWith("/search-monitor")) return json(null);
    return json({ code: "not_found" }, 404);
  });
  const item = { id: "1399", entity: "tv", title: "Show" } as DiscoverItem;
  await requestDiscoverTitle(api, {
    item,
    kind: "hentai",
    integration: "tmdb-integration",
    scopes: discoverScopes([1, 2], ""),
    languages: [],
    automatic: { language: "ja" },
  });
  const requests = calls.filter((call) => call.url === "/api/v1/requests/from-provider");
  assert.deepEqual(
    requests.map((call) => call.body),
    [1, 2].map((season) => ({
      integrationId: "tmdb-integration",
      reference: { entity: "tv", id: "1399", locale: "en-US" },
      kind: "anime",
      scope: { type: "season", season },
      protected: true,
      languages: [],
      resolution: null,
    })),
  );
  const monitors = calls.filter((call) => call.method === "PUT");
  assert.deepEqual(
    monitors.map((call) => call.url),
    ["/api/v1/requests/request-1/search-monitor", "/api/v1/requests/request-2/search-monitor"],
  );
  assert.deepEqual(monitors[0]!.body, {
    generation: null,
    language: "ja",
    enabled: true,
    intervalSeconds: 3600,
    nextSearchAt: null,
    automatic: true,
  });
});

test("books and music request through their own provider", async () => {
  const posted: unknown[] = [];
  const api = new Api("", null, async (url, options) => {
    if (url === "/api/v1/requests/from-provider") {
      posted.push(JSON.parse(String(options.body)));
      return json({ id: "operation" });
    }
    if (url.startsWith("/api/v1/jobs/"))
      return json({
        id: "operation",
        status: "completed",
        result: { type: "request", request: { id: "request", status: "awaiting_approval" } },
      });
    return json({ code: "not_found" }, 404);
  });
  await requestDiscoverTitle(api, {
    item: { id: "30664", entity: "manga", kind: "manga", title: "Akira" } as DiscoverItem,
    kind: "books",
    integration: "anilist-integration",
    scopes: discoverScopes([], ""),
    languages: ["de", "en"],
    automatic: null,
  });
  assert.deepEqual(posted, [
    {
      integrationId: "anilist-integration",
      reference: { entity: "manga", id: "30664", locale: "en" },
      kind: "manga",
      scope: { type: "title" },
      protected: false,
      languages: ["de", "en"],
      resolution: null,
    },
  ]);
});

test("book requests offer the languages a work exists in and mark the ones already held", () => {
  const item = {
    id: "OL27482W",
    entity: "work",
    kind: "book",
    title: "The Hobbit",
    libraryLanguages: ["en"],
    request: { id: "request", status: "monitoring", languages: ["fr"] },
  } as DiscoverItem;
  const choices = bookRequestLanguages(item, { languages: ["en", "de", "fr", "xx"] }, ["de"]);
  assert.deepEqual(
    choices.map((choice) => [choice.code, choice.held]),
    [
      ["de", false],
      ["en", true],
      ["fr", true],
    ],
  );
  assert.deepEqual(
    bookRequestLanguages({ ...item, libraryLanguages: [], request: null }, null, ["sv"]).map(
      (choice) => choice.code,
    ),
    ["de", "en", "fr", "es", "it", "ja", "sv"],
  );
});

test("anime is a category of movies and series", () => {
  assert.equal(discoverTab("anime_movie"), "movie");
  assert.equal(discoverTab("anime"), "series");
  assert.equal(discoverTab("books"), "books");
  assert.deepEqual(discoverVariants("movie"), [
    ["movie", "All"],
    ["anime_movie", "Anime"],
  ]);
  assert.deepEqual(discoverVariants("anime"), [
    ["series", "All"],
    ["anime", "Anime"],
  ]);
  assert.deepEqual(discoverVariants("music"), []);
  assert.equal(discoverFiltersFor("anime_movie").language, false);
  const film = { kind: "movie", entity: "movie" } as DiscoverItem;
  assert.equal(discoverRequestKind("anime_movie", film), "movie");
});
