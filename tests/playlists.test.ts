import assert from "node:assert/strict";
import test from "node:test";
import { Api, ApiError, type FetchOptions } from "../packages/sdk/src/index.ts";
import { Playlists } from "../packages/features/src/playlists.ts";
import type { SmartPlaylistRules } from "../packages/contracts/src/index.ts";

function response(value: unknown) {
  return { ok: true, status: 200, json: async () => value };
}

test("track browsing follows catalog continuations and excludes protected music", async () => {
  const requests: URL[] = [];
  const first = Array.from({ length: 50 }, (_, index) => ({
    id: `track-${index}`,
    protected: index === 7,
  }));
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (url) => {
      const address = new URL(url);
      requests.push(address);
      if (address.pathname.endsWith("/playlists")) return response({ items: [], nextCursor: null });
      return response(
        address.searchParams.has("cursor")
          ? { items: [first[0], { id: "last", protected: false }], nextCursor: null }
          : { items: first, nextCursor: "next-page" },
      );
    }),
  );
  await model.refresh();
  assert.equal(model.getSnapshot().tracks.length, 49);
  assert.equal(model.getSnapshot().nextCursor, "next-page");
  await model.moreTracks();
  assert.equal(model.getSnapshot().tracks.length, 50);
  assert.equal(model.getSnapshot().tracks.at(-1)?.id, "last");
  assert.equal(model.getSnapshot().nextCursor, null);
  assert.equal(model.getSnapshot().trackLoading, false);
  assert.ok(
    requests
      .filter((url) => url.pathname.endsWith("/items"))
      .every(
        (url) =>
          url.searchParams.get("limit") === "50" && url.searchParams.get("section") === "music",
      ),
  );
  assert.ok(!model.getSnapshot().tracks.some((item) => item.protected));
});

test("clearing a playlist scope discards held catalog and playlist refreshes", async () => {
  const pending = new Map<string, (value: ReturnType<typeof response>) => void>();
  const model = new Playlists(
    new Api(
      "https://media.example",
      "test-token",
      async (url) => new Promise((resolve) => pending.set(new URL(url).pathname, resolve)),
    ),
  );
  const refresh = model.refresh();
  model.clear();
  pending.get("/api/v1/items")!(
    response({ items: [{ id: "old", protected: false }], nextCursor: null }),
  );
  pending.get("/api/v1/playlists")!(
    response({
      items: [{ id: "old-list", name: "Old", kind: "manual", revision: 1 }],
      nextCursor: null,
    }),
  );
  await refresh;
  assert.deepEqual(model.getSnapshot().tracks, []);
  assert.deepEqual(model.getSnapshot().playlists, []);
  assert.equal(model.getSnapshot().nextCursor, null);
  assert.equal(model.getSnapshot().trackLoading, false);
});

test("a retired playlist write cannot reread or restore its selection", async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  let reads = 0;
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (_, options) => {
      if (options.method === "PATCH")
        return new Promise((resolve) => {
          finish = resolve;
        });
      reads++;
      return response({
        id: "list",
        name: "List",
        kind: "manual",
        revision: 1,
        hasMore: false,
        items: [{ id: "a" }],
      });
    }),
  );
  await model.select("list");
  const adding = model.add("b");
  model.clear();
  finish(response(null));
  await adding;
  assert.equal(reads, 1);
  assert.equal(model.getSnapshot().selected, null);
  assert.equal(model.getSnapshot().selectedId, "");
  assert.equal(model.getSnapshot().busy, false);
});

test("a delayed selection cannot replace a newer playlist or a cleared selection", async () => {
  const pending = new Map<string, (result: ReturnType<typeof response>) => void>();
  const api = new Api(
    "https://media.example",
    "test-token",
    async (url) =>
      new Promise((resolve) => {
        pending.set(url, resolve);
      }),
  );
  const model = new Playlists(api);
  const first = model.select("first");
  const second = model.select("second");
  assert.equal(model.getSnapshot().selected, null);
  pending.get("https://media.example/api/v1/playlists/second")!(
    response({
      id: "second",
      name: "Second",
      kind: "manual",
      revision: 1,
      hasMore: false,
      items: [],
    }),
  );
  await second;
  pending.get("https://media.example/api/v1/playlists/first")!(
    response({
      id: "first",
      name: "First",
      kind: "manual",
      revision: 1,
      hasMore: false,
      items: [],
    }),
  );
  await first;
  assert.equal(model.getSnapshot().selected?.id, "second");
  const late = model.select("late");
  await model.select("");
  pending.get("https://media.example/api/v1/playlists/late")!(
    response({ id: "late", name: "Late", kind: "manual", revision: 1, hasMore: false, items: [] }),
  );
  await late;
  assert.equal(model.getSnapshot().selected, null);
  assert.equal(model.getSnapshot().selectedId, "");
  assert.equal(model.getSnapshot().loading, false);
});

test("playlist writes serialize edits and prevent switching the target during a save", async () => {
  const writes: FetchOptions[] = [];
  let finish!: (result: ReturnType<typeof response>) => void;
  let saved = false;
  const api = new Api("https://media.example", "test-token", async (_, options) => {
    if (options.method === "PATCH") {
      writes.push(options);
      return new Promise((resolve) => {
        finish = resolve;
      });
    }
    return response({
      id: "list",
      name: "List",
      kind: "manual",
      revision: saved ? 2 : 1,
      hasMore: false,
      items: saved ? [{ id: "a" }, { id: "b" }] : [{ id: "a" }],
    });
  });
  const model = new Playlists(api);
  await model.select("list");
  await model.add("a");
  assert.equal(writes.length, 0);
  const adding = model.add("b");
  await model.add("c");
  await model.select("other");
  assert.equal(model.getSnapshot().selectedId, "list");
  assert.equal(model.getSnapshot().busy, true);
  assert.equal(writes.length, 1);
  assert.deepEqual(JSON.parse(writes[0].body as string), {
    name: "List",
    revision: 1,
    definition: { kind: "manual", items: ["a", "b"] },
  });
  saved = true;
  finish(response(null));
  await adding;
  assert.equal(model.getSnapshot().busy, false);
  assert.deepEqual(
    model.getSnapshot().selected?.items?.map((item) => item.id),
    ["a", "b"],
  );
});

test("a rejected edit retains the playlist and releases its controls for recovery", async () => {
  const api = new Api("https://media.example", "test-token", async (_, options) =>
    options.method === "PATCH"
      ? { ok: false, status: 403, json: async () => ({ code: "forbidden" }) }
      : response({
          id: "list",
          name: "List",
          kind: "manual",
          revision: 1,
          hasMore: false,
          items: [{ id: "a" }],
        }),
  );
  const model = new Playlists(api);
  await model.select("list");
  await assert.rejects(
    model.remove("a"),
    (error: unknown) => error instanceof ApiError && error.status === 403,
  );
  assert.equal(model.getSnapshot().busy, false);
  assert.deepEqual(
    model.getSnapshot().selected?.items?.map((item) => item.id),
    ["a"],
  );
});

test("smart creation snapshots its rules and selects evaluated tracks without enabling manual edits", async () => {
  const rules: SmartPlaylistRules = {
    mode: "all",
    conditions: [{ field: "title", contains: "Night" }],
  };
  let release!: () => void;
  let started!: () => void;
  const blocked = new Promise<void>((resolve) => {
    release = resolve;
  });
  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });
  let posted: { name: string; definition: { rules: SmartPlaylistRules } } | undefined;
  const selected = {
    id: "smart",
    name: "Night",
    kind: "smart",
    revision: 1,
    rules: { mode: "all", conditions: [{ field: "title", contains: "Night" }] },
    items: [{ id: "a" }],
    hasMore: false,
  };
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (url, options) => {
      const route = new URL(url).pathname;
      if (options.method === "POST") {
        posted = JSON.parse(options.body as string);
        started();
        await blocked;
        return response({ id: "smart" });
      }
      if (route.endsWith("/items")) return response({ items: [], nextCursor: null });
      if (route.endsWith("/playlists"))
        return response({
          items: [{ id: "smart", name: "Night", kind: "smart", revision: 1 }],
          nextCursor: null,
        });
      return response(selected);
    }),
  );
  const creating = model.create(" Night ", rules);
  await entered;
  rules.conditions[0] = { field: "title", contains: "Changed while saving" };
  release();
  await creating;
  assert.equal(posted?.name, "Night");
  assert.deepEqual(posted?.definition.rules.conditions, [{ field: "title", contains: "Night" }]);
  assert.equal(model.getSnapshot().selectedId, "smart");
  assert.deepEqual(model.getSnapshot().selected?.rules?.conditions, [
    { field: "title", contains: "Night" },
  ]);
  assert.deepEqual(
    model.getSnapshot().selected?.items.map((item) => item.id),
    ["a"],
  );
  await assert.rejects(model.add("b"), /rules/);
  await assert.rejects(model.remove("a"), /rules/);
});

test("conflicting smart edits retain the draft target and deletion uses the reloaded revision", async () => {
  const rules: SmartPlaylistRules = { mode: "all", conditions: [{ field: "favorite" }] };
  let remote = {
    id: "smart",
    name: "Favorites",
    kind: "smart",
    revision: 4,
    rules,
    items: [],
    hasMore: false,
  };
  let deleted = false;
  let deletion: URL | undefined;
  let update: unknown;
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (url, options) => {
      const address = new URL(url);
      if (options.method === "PATCH") {
        update = JSON.parse(options.body as string);
        return { ok: false, status: 409, json: async () => ({ code: "playlist_changed" }) };
      }
      if (options.method === "DELETE") {
        deletion = address;
        deleted = true;
        return { ok: true, status: 204, json: async () => null };
      }
      if (address.pathname.endsWith("/items")) return response({ items: [], nextCursor: null });
      if (address.pathname.endsWith("/playlists"))
        return response({ items: deleted ? [] : [remote], nextCursor: null });
      return response(remote);
    }),
  );
  await model.select("smart");
  await assert.rejects(
    model.saveRules("Mine", rules),
    (error: unknown) => error instanceof ApiError && error.code === "playlist_changed",
  );
  assert.equal(model.getSnapshot().selected?.revision, 4);
  assert.equal(model.getSnapshot().busy, false);
  assert.deepEqual(update, { name: "Mine", revision: 4, definition: { kind: "smart", rules } });
  remote = { ...remote, name: "Another editor", revision: 5 };
  await model.select("smart");
  await model.delete(remote);
  assert.equal(deletion?.searchParams.get("revision"), "5");
  assert.equal(model.getSnapshot().selected, null);
  assert.equal(model.getSnapshot().selectedId, "");
});

test("retiring a smart save prevents follow-up reads and stale selection restoration", async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  let reads = 0;
  const rules: SmartPlaylistRules = { mode: "any", conditions: [{ field: "favorite" }] };
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (_, options) => {
      if (options.method === "PATCH")
        return new Promise((resolve) => {
          finish = resolve;
        });
      reads++;
      return response({
        id: "smart",
        name: "Smart",
        kind: "smart",
        revision: 1,
        rules,
        items: [],
        hasMore: false,
      });
    }),
  );
  await model.select("smart");
  const saving = model.saveRules("Saved", rules);
  model.clear();
  finish(response(null));
  await saving;
  assert.equal(reads, 1);
  assert.equal(model.getSnapshot().selected, null);
  assert.equal(model.getSnapshot().busy, false);
});

test("rule library choices exclude protected and unavailable roots and ignore retired responses", async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  let requests = 0;
  const model = new Playlists(
    new Api("https://media.example", "test-token", async () => {
      requests++;
      if (requests > 1)
        return new Promise((resolve) => {
          finish = resolve;
        });
      return response({
        items: [
          { id: "music", name: "Music", kinds: ["music"], protected: false, available: true },
          { id: "locked", name: "Private", kinds: ["music"], protected: true, available: true },
          { id: "offline", name: "Offline", kinds: ["music"], protected: false, available: false },
          { id: "video", name: "Movies", kinds: ["movie"], protected: false, available: true },
        ],
        nextCursor: null,
      });
    }),
  );
  await model.loadLibraries();
  assert.deepEqual(
    model.getSnapshot().libraries.map((library) => library.id),
    ["music"],
  );
  const pending = model.loadLibraries();
  await model.loadLibraries();
  assert.equal(requests, 2);
  model.clear();
  finish(
    response({
      items: [{ id: "late", kinds: ["music"], protected: false, available: true }],
      nextCursor: null,
    }),
  );
  await pending;
  assert.deepEqual(model.getSnapshot().libraries, []);
  assert.equal(model.getSnapshot().librariesLoaded, false);
  assert.equal(model.getSnapshot().librariesLoading, false);
});

test("a manual playlist can be renamed, reordered, played and deleted from the list", async () => {
  let remote = {
    id: "list",
    name: "Evening",
    kind: "manual",
    revision: 1,
    hasMore: false,
    items: [{ id: "a" }, { id: "b" }, { id: "c" }],
  };
  const deletions: string[] = [];
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (url, options) => {
      const address = new URL(url);
      if (options.method === "PATCH") {
        const change = JSON.parse(options.body as string);
        assert.equal(change.revision, remote.revision);
        remote = {
          ...remote,
          name: change.name,
          revision: remote.revision + 1,
          items: change.definition.items.map((id: string) => ({ id })),
        };
        return response(null);
      }
      if (options.method === "DELETE") {
        deletions.push(address.searchParams.get("revision")!);
        return { ok: true, status: 204, json: async () => null };
      }
      if (address.pathname.endsWith("/items")) return response({ items: [], nextCursor: null });
      if (address.pathname.endsWith("/playlists")) {
        const { id, name, kind, revision } = remote;
        return response({
          items: deletions.length ? [] : [{ id, name, kind, revision }],
          nextCursor: null,
        });
      }
      return response(remote);
    }),
  );
  await model.refresh();
  await model.select("list");
  await model.move("a", -1);
  await model.move("c", 1);
  assert.equal(remote.revision, 1);
  await model.move("c", -1);
  assert.deepEqual(await model.trackIds("list"), ["a", "c", "b"]);
  await model.rename(" Night ");
  assert.equal(model.getSnapshot().selected?.name, "Night");
  assert.deepEqual(await model.trackIds("list"), ["a", "c", "b"]);
  await model.select("");
  const [listed] = model.getSnapshot().playlists;
  assert.deepEqual(listed, { id: "list", name: "Night", kind: "manual", revision: 3 });
  await model.delete(listed!);
  assert.deepEqual(deletions, ["3"]);
  assert.deepEqual(model.getSnapshot().playlists, []);
});

test("playing a playlist from the list rejects empty and oversized playlists", async () => {
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (url) =>
      response({
        id: "list",
        name: "List",
        kind: "smart",
        revision: 1,
        hasMore: url.endsWith("/large"),
        items: url.endsWith("/large") ? [{ id: "a" }] : [],
      }),
    ),
  );
  await assert.rejects(model.trackIds("large"), /reduce this playlist/);
  await assert.rejects(model.trackIds("empty"), /no tracks/);
});

test("tracks are added to a chosen or new playlist without opening it", async () => {
  const writes: { method: string; body: unknown }[] = [];
  const model = new Playlists(
    new Api("https://media.example", "test-token", async (url, options) => {
      const { pathname } = new URL(url);
      if (options.method === "PATCH" || options.method === "POST") {
        writes.push({ method: options.method, body: JSON.parse(options.body as string) });
        return response({ id: "created" });
      }
      if (pathname.endsWith("/playlists"))
        return response({
          items: [
            { id: "list", name: "Evening", kind: "manual", revision: 4 },
            { id: "rules", name: "Even more", kind: "smart", revision: 1 },
          ],
          nextCursor: null,
        });
      return response({
        id: "list",
        name: "Evening",
        kind: "manual",
        revision: 4,
        hasMore: false,
        items: [{ id: "a" }],
      });
    }),
  );
  assert.deepEqual(
    (await model.findManual("even")).map((playlist) => playlist.id),
    ["list"],
  );
  await model.addTo({ id: "list" }, ["a", "b"]);
  await model.addTo({ id: "list" }, ["a"]);
  await model.addTo({ name: " Road trip " }, ["c"]);
  assert.deepEqual(writes, [
    {
      method: "PATCH",
      body: {
        revision: 4,
        name: "Evening",
        definition: { kind: "manual", items: ["a", "b"] },
      },
    },
    {
      method: "POST",
      body: { name: "Road trip", definition: { kind: "manual", items: ["c"] } },
    },
  ]);
  assert.equal(model.getSnapshot().selectedId, "");
  assert.equal(model.getSnapshot().busy, false);
});
