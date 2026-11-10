import assert from "node:assert/strict";
import test from "node:test";
import type { MediaRequest } from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";
import { loadHome, requestSummary } from "../packages/features/src/home.ts";

const request = (status: MediaRequest["status"]) => ({ status }) as MediaRequest;

test("request summary counts open work by what it needs next", () => {
  assert.deepEqual(
    requestSummary([
      request("monitoring"),
      request("downloading"),
      request("needs_attention"),
      request("awaiting_approval"),
      request("available"),
      request("cancelled"),
    ]),
    { active: 2, attention: 1, approval: 1 },
  );
});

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
          : [{ status: "downloading" }];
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
  assert.equal((await loadHome(api, { requests: false })).requests, null);
});
