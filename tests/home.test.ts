import assert from "node:assert/strict";
import test from "node:test";
import type { HomeRow } from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";
import {
  homeRowLabel,
  loadHome,
  movedHomeRow,
  saveHomeRows,
  withoutContinueWatching,
} from "../packages/features/src/home.ts";

const row = (kind: HomeRow["kind"], hidden = false, collection?: [string, string]): HomeRow => ({
  kind,
  collectionId: collection?.[0] ?? null,
  name: collection?.[1] ?? null,
  hidden,
});

function homeApi(rows: HomeRow[], items: Record<string, string[]>) {
  const requests: { path: string; method: string; body: unknown }[] = [];
  const api = new Api("https://media.example", "token", async (input, init) => {
    const url = new URL(String(input));
    requests.push({
      path: `${url.pathname}${url.search}`,
      method: init?.method ?? "GET",
      body: init?.body ? JSON.parse(String(init.body)) : null,
    });
    const list = (key: string) => ({
      items: (items[key] ?? []).map((id) => ({ id })),
      nextCursor: null,
    });
    const body =
      url.pathname === "/api/v1/settings/home"
        ? { rows }
        : url.pathname === "/api/v1/items"
          ? list(
              url.searchParams.get("section") ??
                url.searchParams.get("collectionId") ??
                (url.searchParams.has("watchlist") ? "watchlist" : ""),
            )
          : url.pathname === "/api/v1/books"
            ? list("reading")
            : url.pathname === "/api/v1/requests/summary"
              ? { active: 1, attention: 0, approval: 0 }
              : list(url.pathname);
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  return { api, requests };
}

test("home shows each person's rows in their order without hidden or empty ones", async () => {
  const rows = [
    row("watchlist"),
    row("continue_watching"),
    row("collection", false, ["collection", "Favourites"]),
    row("reading"),
    row("movies", true),
    row("series"),
  ];
  const { api, requests } = homeApi(rows, {
    watchlist: ["wanted"],
    collection: ["picked"],
    reading: ["book"],
    movies: ["movie"],
    "/api/v1/continue-watching-items": ["started"],
  });
  const home = await loadHome(api, { requests: true });
  assert.deepEqual(
    home.rows.map(({ row, items, books }) => [
      homeRowLabel(row),
      [...items, ...books].map((entry) => entry.id),
    ]),
    [
      ["Watchlist", ["wanted"]],
      ["Continue watching", ["started"]],
      ["Favourites", ["picked"]],
      ["Continue reading", ["book"]],
    ],
  );
  assert.equal(home.empty, false);
  assert.deepEqual(home.requests, { active: 1, attention: 0, approval: 0 });
  assert(!requests.some(({ path }) => path.includes("section=movies")));
  assert.equal((await loadHome(api, { requests: false })).requests, null);
  assert.deepEqual(
    withoutContinueWatching(home, "started").rows.map(({ row }) => homeRowLabel(row)),
    ["Watchlist", "Favourites", "Continue reading"],
  );
});

test("home counts as empty only when nothing is hidden", async () => {
  const visible = [row("continue_watching"), row("movies")];
  assert.equal((await loadHome(homeApi(visible, {}).api, { requests: false })).empty, true);
  const hidden = [row("continue_watching"), row("movies", true)];
  assert.equal((await loadHome(homeApi(hidden, {}).api, { requests: false })).empty, false);
});

test("home rows move within the list and are saved without their names", async () => {
  const rows = [row("watchlist"), row("movies", true), row("collection", false, ["id", "Name"])];
  assert.deepEqual(
    movedHomeRow(rows, 2, 0).map((entry) => entry.kind),
    ["collection", "watchlist", "movies"],
  );
  assert.deepEqual(movedHomeRow(rows, 0, 9).at(-1)?.kind, "watchlist");
  const { api, requests } = homeApi(rows, {});
  await saveHomeRows(api, rows);
  const { path, method, body } = requests[0]!;
  assert.equal(`${method} ${path}`, "PUT /api/v1/settings/home");
  assert.deepEqual(body, {
    rows: [
      { kind: "watchlist", collectionId: null, hidden: false },
      { kind: "movies", collectionId: null, hidden: true },
      { kind: "collection", collectionId: "id", hidden: false },
    ],
  });
});
