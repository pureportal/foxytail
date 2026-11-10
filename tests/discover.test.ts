import assert from "node:assert/strict";
import { test } from "node:test";
import type { DiscoverItem, Integration, Library } from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";
import {
  discoverAcquisition,
  discoverAcquisitionHint,
  discoverPagePath,
  discoverScopes,
  requestDiscoverTitle,
} from "../packages/features/src/discover.ts";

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
    managed: true,
    available: true,
    protected: false,
    ...changes,
  }) as Library;

const integration = (kind: string, changes: Partial<Integration> = {}) =>
  ({ id: kind, kind, enabled: true, can_import: true, ...changes }) as Integration;

test("discover pages search before listing and keep filters", () => {
  const search = {
    kind: "series",
    query: "",
    genre: "18",
    year: "",
    sort: "rating",
    language: "",
  } as const;
  assert.equal(
    discoverPagePath(search, 2, "trending"),
    "/api/v1/discover?kind=series&page=2&list=trending&genre=18&sort=rating",
  );
  assert.equal(
    discoverPagePath({ ...search, query: " dune " }, 1, "trending"),
    "/api/v1/discover?kind=series&page=1&query=dune&genre=18&sort=rating",
  );
});

test("discover scopes request titles, seasons or a single episode", () => {
  assert.deepEqual(discoverScopes([], ""), [{ type: "title" }]);
  assert.deepEqual(discoverScopes([1, 3], ""), [
    { type: "season", season: 1 },
    { type: "season", season: 3 },
  ]);
  assert.deepEqual(discoverScopes([2], "5"), [{ type: "episode", season: 2, episode: 5 }]);
});

test("automatic downloads need an indexer, an importing downloader and a library", () => {
  const libraries = [library({}), library({ id: "private", protected: true })];
  const ready = discoverAcquisition("movie", libraries, [
    integration("newznab"),
    integration("sabnzbd"),
  ]);
  assert.equal(ready.downloader?.id, "sabnzbd");
  assert.equal(ready.missing, null);
  assert.deepEqual(
    discoverAcquisition("adult", libraries, [
      integration("newznab"),
      integration("sabnzbd"),
    ]).libraries.map((entry) => entry.id),
    ["private"],
  );
  const missing = discoverAcquisition("movie", libraries, [
    integration("newznab", { enabled: false }),
    integration("sabnzbd"),
  ]);
  assert.equal(missing.downloader, null);
  assert.equal(
    discoverAcquisitionHint("movie", missing.missing!),
    "Add an indexer to download automatically.",
  );
  const unmanaged = discoverAcquisition(
    "hentai",
    [library({ kinds: ["anime"] })],
    [integration("newznab"), integration("sabnzbd")],
  );
  assert.equal(unmanaged.missing, "library");
  assert.equal(
    discoverAcquisitionHint("hentai", "library"),
    "Allow downloads into a protected anime library first.",
  );
});

test("requesting a discover title monitors each scope and starts automatic search", async () => {
  const calls: { url: string; method: string; body: unknown }[] = [];
  let operations = 0;
  const api = new Api("", null, async (url, options) => {
    const body = options.body ? JSON.parse(String(options.body)) : null;
    calls.push({ url, method: options.method ?? "GET", body });
    if (url === "/api/v1/metadata/search/providers")
      return json([{ id: "tmdb-integration", provider: "tmdb" }]);
    if (url === "/api/v1/requests/from-provider") return json({ id: `operation-${++operations}` });
    if (url.startsWith("/api/v1/provider-operations/"))
      return json({
        id: url.split("/").at(-1),
        state: "ready",
        result: { request: { id: `request-${url.at(-1)}`, status: "monitoring" } },
      });
    if (url.endsWith("/search-monitor") && options.method === "PUT") return json({});
    if (url.endsWith("/search-monitor")) return json(null);
    return json({ error: "not_found" }, 404);
  });
  const item = { id: "1399", entity: "tv", title: "Show" } as DiscoverItem;
  await requestDiscoverTitle(api, {
    item,
    kind: "hentai",
    scopes: discoverScopes([1, 2], ""),
    automatic: { downloader: "sabnzbd", decisionProfile: "profile", language: "ja" },
  });
  const requests = calls.filter((call) => call.url === "/api/v1/requests/from-provider");
  assert.deepEqual(
    requests.map((call) => call.body),
    [1, 2].map((season) => ({
      integration_id: "tmdb-integration",
      reference: { entity: "tv", id: "1399", locale: "en-US" },
      kind: "anime",
      scope: { type: "season", season },
      protected: true,
    })),
  );
  const monitors = calls.filter((call) => call.method === "PUT");
  assert.deepEqual(
    monitors.map((call) => call.url),
    ["/api/v1/requests/request-1/search-monitor", "/api/v1/requests/request-2/search-monitor"],
  );
  assert.deepEqual(monitors[0]!.body, {
    generation: null,
    decision_profile_id: "profile",
    policy: { language: "ja" },
    enabled: true,
    interval_seconds: 3600,
    next_search_at: null,
    automatic: { downloader_id: "sabnzbd", category: "" },
  });
});
