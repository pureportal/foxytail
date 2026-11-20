import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { loadHome } from "../packages/features/src/home.ts";

test("home loads recently added shelves, reading and requests and skips empty shelves", async () => {
  const paths: string[] = [];
  const api = new Api("https://media.example", "token", async (input) => {
    const url = new URL(String(input));
    paths.push(`${url.pathname}${url.search}`);
    const body =
      url.pathname === "/api/v1/items"
        ? {
            items: url.searchParams.get("section") === "movies" ? [{ id: "movie" }] : [],
            next_cursor: null,
          }
        : url.pathname === "/api/v1/books"
          ? { items: [{ id: "book" }], next_cursor: null }
          : { active: 1, attention: 0, approval: 0 };
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  const home = await loadHome(api, { requests: true });
  assert.deepEqual(
    home.shelves.map((shelf) => [shelf.section, shelf.items.length]),
    [["movies", 1]],
  );
  assert.deepEqual(
    home.reading.map((book) => book.id),
    ["book"],
  );
  assert.deepEqual(home.requests, { active: 1, attention: 0, approval: 0 });
  assert(paths.includes("/api/v1/items?section=series&sort=added&group_titles=true&limit=20"));
  assert(paths.includes("/api/v1/requests/summary"));
  assert.equal((await loadHome(api, { requests: false })).requests, null);
});
