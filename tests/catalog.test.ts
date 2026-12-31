import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import {
  Catalog,
  itemPosterIcon,
  itemTitle,
  itemTitles,
} from "../packages/features/src/catalog.ts";
import type { Item } from "../packages/contracts/src/index.ts";

const response = (items: unknown[], nextCursor: string | null) => ({
  ok: true,
  status: 200,
  json: async () => ({ items, nextCursor }),
});
const items = (first: number, count: number) =>
  Array.from({ length: count }, (_, index) => ({ id: `item-${first + index}` }));

test("refreshing the same view keeps rows available while a new search clears them", async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  let first = true;
  const api = new Api("https://media.example", "token", async () => {
    if (first) {
      first = false;
      return response([{ id: "movie" }], null);
    }
    return new Promise((resolve) => {
      finish = resolve;
    });
  });
  const model = new Catalog(api);
  await model.refresh();
  const refresh = model.refresh();
  assert.deepEqual(model.getSnapshot().items, [{ id: "movie" }]);
  assert.equal(model.getSnapshot().loading, true);
  finish(response([{ id: "movie" }], null));
  await refresh;
  const search = model.refresh({ query: "different" });
  assert.deepEqual(model.getSnapshot().items, []);
  finish(response([], null));
  await search;
});

test("catalog pages retain their filters, serialize loading and finish at the last page", async () => {
  const paths: URL[] = [];
  let resolve!: (value: ReturnType<typeof response>) => void;
  const api = new Api("https://media.example", "token", async (path) => {
    const url = new URL(path);
    paths.push(url);
    return url.searchParams.has("cursor")
      ? new Promise((yes) => {
          resolve = yes;
        })
      : response(items(0, 50), "page-50");
  });
  const model = new Catalog(api);
  const filter = { query: "My movie", libraryId: "library", favorites: true };
  await model.refresh(filter);
  filter.query = "Changed input";
  const next = model.more();
  await model.more();
  assert.equal(paths.length, 2);
  assert.equal(paths[1].searchParams.get("query"), "My movie");
  assert.equal(paths[1].searchParams.get("libraryId"), "library");
  assert.equal(paths[1].searchParams.get("favorites"), "true");
  assert.equal(paths[1].searchParams.get("cursor"), "page-50");
  resolve(response([{ id: "item-49" }, { id: "item-50" }], null));
  await next;
  assert.equal(model.getSnapshot().items.length, 51);
  assert.equal(model.getSnapshot().nextCursor, null);
  assert.equal(model.getSnapshot().loading, false);
  await model.more();
  assert.equal(paths.length, 2);
});

test("new searches and privacy clears discard obsolete catalog data and failures", async () => {
  const pending = new Map<
    string,
    { resolve: (value: ReturnType<typeof response>) => void; reject: (error: Error) => void }
  >();
  const api = new Api("https://media.example", "token", async (path) => {
    const query = new URL(path).searchParams.get("query")!;
    return new Promise((resolve, reject) => {
      pending.set(query, { resolve, reject });
    });
  });
  const model = new Catalog(api);
  const old = model.refresh({ query: "private" });
  const current = model.refresh({ query: "ordinary" });
  pending.get("ordinary")!.resolve(response([{ id: "ordinary" }], null));
  await current;
  pending.get("private")!.reject(new Error("Obsolete private response"));
  await old;
  assert.equal(model.getSnapshot().items[0].id, "ordinary");
  const later = model.refresh({ query: "private again" });
  model.clear();
  pending.get("private again")!.resolve(response(items(0, 50), "page-50"));
  await later;
  assert.deepEqual(model.getSnapshot(), {
    items: [],
    loading: false,
    failed: false,
    nextCursor: null,
  });
});

test("a failed load is remembered until the next attempt", async () => {
  let broken = true;
  const api = new Api("https://media.example", "token", async () => {
    if (broken) throw new Error("Offline");
    return response([{ id: "found" }], null);
  });
  const model = new Catalog(api);
  await assert.rejects(model.refresh());
  assert.deepEqual(model.getSnapshot(), {
    items: [],
    loading: false,
    failed: true,
    nextCursor: null,
  });
  broken = false;
  const retried = model.refresh();
  assert.equal(model.getSnapshot().failed, false);
  await retried;
  assert.equal(model.getSnapshot().failed, false);
  assert.equal(model.getSnapshot().items[0].id, "found");
});

test("a held page cannot append after replacement and invalid continuations permit recovery", async () => {
  let resolve!: (value: ReturnType<typeof response>) => void;
  let invalid = true;
  const api = new Api("https://media.example", "token", async (path) => {
    const url = new URL(path);
    if (url.searchParams.has("cursor"))
      return new Promise((yes) => {
        resolve = yes;
      });
    if (url.searchParams.get("query") === "new") return response([{ id: "new" }], null);
    if (url.searchParams.get("query") === "invalid")
      return response(items(0, 50), invalid ? "" : "page-50");
    return response(items(0, 50), "page-50");
  });
  const model = new Catalog(api);
  await model.refresh();
  const late = model.more();
  await model.refresh({ query: "new" });
  resolve(response(items(50, 50), "page-100"));
  await late;
  assert.deepEqual(model.getSnapshot().items, [{ id: "new" }]);
  await assert.rejects(model.refresh({ query: "invalid" }), /Invalid catalog page/);
  assert.equal(model.getSnapshot().loading, false);
  invalid = false;
  await model.refresh({ query: "invalid" });
  assert.equal(model.getSnapshot().nextCursor, "page-50");
});

test("catalog continuation loops fail without appending and a refresh permits recovery", async () => {
  const api = new Api("https://media.example", "token", async (path) =>
    response(items(new URL(path).searchParams.has("cursor") ? 50 : 0, 50), "repeated"),
  );
  const model = new Catalog(api);
  await model.refresh();
  await assert.rejects(model.more(), /Invalid catalog page/);
  assert.equal(model.getSnapshot().items.length, 50);
  assert.equal(model.getSnapshot().loading, false);
  await model.refresh();
  assert.equal(model.getSnapshot().nextCursor, "repeated");
});

test("library items open the series, movie or album they belong to", () => {
  const item = (fields: Partial<Item>): Item => ({
    id: "item",
    libraryId: "library",
    title: "Title",
    kind: "movie",
    metadata: {},
    protected: false,
    ...fields,
  });
  assert.deepEqual(itemTitle(item({ kind: "series", seriesId: "series" })), {
    type: "series",
    id: "series",
  });
  assert.deepEqual(itemTitle(item({ movieId: "movie" })), { type: "movie", id: "movie" });
  assert.deepEqual(itemTitle(item({ kind: "music", releaseId: "album" })), {
    type: "release",
    id: "album",
  });
  assert.deepEqual(itemTitle(item({ id: "book", kind: "manga" })), { type: "book", id: "book" });
  assert.equal(itemTitle(item({ movieId: null })), null);
  assert.equal(itemPosterIcon(item({ kind: "series", seriesId: "series" })), "series");
  assert.equal(itemPosterIcon(item({ kind: "series" })), "series");
  assert.equal(itemPosterIcon(item({ kind: "music" })), "music");
  assert.equal(itemPosterIcon(item({ id: "book", kind: "manga" })), "book");
  assert.equal(itemPosterIcon(item({ kind: "movie" })), "movies");
  assert.deepEqual(
    itemTitles([
      item({ id: "one", kind: "music", releaseId: "album", parentTitle: "Album" }),
      item({ id: "two", kind: "music", releaseId: "album", parentTitle: "Album" }),
      item({ id: "loose", kind: "music", releaseId: null }),
      item({ id: "book", kind: "book", title: "Book", parentTitle: null }),
    ]),
    [
      { target: { type: "release", id: "album" }, title: "Album" },
      { target: { type: "book", id: "book" }, title: "Book" },
    ],
  );
});
