import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { ReleaseCatalog } from "../packages/features/src/release-catalog.ts";

const items = (offset: number, count = 50, search = "search") =>
  Array.from({ length: count }, (_, index) => ({
    id: `release-${offset + index}`,
    search_id: search,
  }));
const response = (offset: number, count = 50, next: string | null = `page-${offset + count}`) => ({
  ok: true,
  status: 200,
  json: async () => ({
    items: items(offset, count),
    cursor: `page-${offset}`,
    next_cursor: next,
    search: { id: "search", next_offset: null, total: 607, loaded: 607 },
  }),
});

test("release navigation retains snapshot cursors and bounds rendered candidates", async () => {
  const urls: URL[] = [];
  const api = new Api("https://media.example", "token", async (path) => {
    const url = new URL(path);
    urls.push(url);
    const offset = Number(url.searchParams.get("cursor")?.replace("page-", "") ?? 0);
    return response(offset, offset === 100 ? 7 : 50, offset === 100 ? null : `page-${offset + 50}`);
  });
  const model = new ReleaseCatalog(api, "request");
  await model.refresh("search");
  await model.next();
  assert.equal(model.getSnapshot().items.length, 50);
  assert.equal(model.getSnapshot().items[0].id, "release-50");
  await model.next();
  assert.equal(model.getSnapshot().items.length, 7);
  await model.next();
  assert.equal(urls.length, 3);
  await model.previous();
  await model.previous();
  assert.equal(urls.at(-1)!.searchParams.get("cursor"), "page-0");
  assert.equal(model.getSnapshot().canPrevious, false);
  for (const url of urls) {
    assert.equal(url.pathname, "/api/v1/requests/request/releases");
    assert.equal(url.searchParams.get("search_id"), "search");
    assert.equal(url.searchParams.get("limit"), "50");
  }
});

test("failed or malformed release pages retain the current page and permit retry", async () => {
  let fail = true;
  const api = new Api("https://media.example", "token", async (path) => {
    if (!new URL(path).searchParams.has("cursor")) return response(0);
    if (fail) throw new Error("Connection lost");
    return response(50, 3, null);
  });
  const model = new ReleaseCatalog(api, "request");
  await model.refresh();
  await assert.rejects(model.next(), /Connection lost/);
  assert.equal(model.getSnapshot().items[0].id, "release-0");
  assert.equal(model.getSnapshot().canPrevious, false);
  assert.equal(model.getSnapshot().loading, false);
  fail = false;
  await model.next();
  assert.equal(model.getSnapshot().items[0].id, "release-50");
  for (const invalid of [
    { ...(await response(0).json()), items: items(0, 51) },
    { ...(await response(0).json()), next_cursor: "page-0" },
    { ...(await response(0).json()), items: items(0, 50, "other") },
    { ...(await response(0).json()), items: [...items(0, 49), items(0, 1)[0]] },
  ]) {
    const broken = new ReleaseCatalog(
      new Api("", null, async () => ({ ok: true, status: 200, json: async () => invalid })),
      "request",
    );
    await assert.rejects(broken.refresh("search"), /Invalid release page/);
    assert.equal(broken.getSnapshot().loaded, false);
  }
});

test("refresh and privacy clears discard delayed release pages and obsolete failures", async () => {
  const pending = new Map<
    string,
    { resolve: (value: ReturnType<typeof response>) => void; reject: (error: Error) => void }
  >();
  const api = new Api(
    "https://media.example",
    "token",
    async (path) =>
      new Promise((resolve, reject) => {
        pending.set(new URL(path).searchParams.get("search_id") ?? "all", { resolve, reject });
      }),
  );
  const model = new ReleaseCatalog(api, "request");
  const old = model.refresh("old");
  const current = model.refresh();
  pending.get("all")!.resolve(response(50, 2, null));
  await current;
  pending.get("old")!.reject(new Error("Obsolete failure"));
  await old;
  assert.equal(model.getSnapshot().items[0].id, "release-50");
  const closed = model.refresh("private");
  model.clear();
  pending.get("private")!.resolve(response(0));
  await closed;
  assert.deepEqual(model.getSnapshot(), {
    items: [],
    search: null,
    nextCursor: null,
    canPrevious: false,
    loading: false,
    loaded: false,
  });
});

test("concurrent navigation issues one request and later profile changes reject its response", async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  let calls = 0;
  const api = new Api("https://media.example", "token", async () =>
    ++calls === 1
      ? response(0)
      : new Promise((resolve) => {
          finish = resolve;
        }),
  );
  const model = new ReleaseCatalog(api, "request");
  await model.refresh();
  const next = model.next();
  await model.next();
  assert.equal(calls, 2);
  model.clear();
  api.forgetSession();
  finish(response(50));
  await next;
  assert.equal(model.getSnapshot().items.length, 0);
});
