import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import { Collections } from "../packages/features/src/collections.ts";
import type { CollectionChoice } from "@foxytail/contracts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function api(request: (path: string, method?: string, body?: unknown) => Promise<unknown>): Api {
  const value = { request, sessionClient: () => value };
  return value as unknown as Api;
}
const collection = (id: string, revision = 3) => ({
  id,
  name: id,
  library_id: "library",
  revision,
  protected: false,
  entry_count: 1,
});
const page = (id: string) => ({
  collection: collection(id),
  items: [
    { id: "entry", position: 0, choice: { target: { type: "item", id: "item" }, title: id } },
  ],
  next_cursor: null,
});

test("collection selection and profile clear reject delayed data and stale mutation results", async () => {
  const held = deferred<unknown>();
  const created = deferred<unknown>();
  const paths: string[] = [];
  const model = new Collections(
    api(async (path, method) => {
      paths.push(path);
      if (method === "POST") return created.promise;
      if (path === "/api/v1/collections/old/entries") return held.promise;
      if (path.endsWith("/entries")) return page("new");
      if (path === "/api/v1/libraries") return [];
      return { items: [], next_cursor: null };
    }),
  );
  const selecting = model.select("old");
  await model.select("new");
  held.resolve(page("old"));
  await selecting;
  assert.equal(model.getSnapshot().selected?.id, "new");
  const writing = model.create("Private old name");
  model.clear();
  created.resolve(collection("obsolete"));
  await writing;
  assert.equal(model.getSnapshot().selected, null);
  assert.deepEqual(model.getSnapshot().entries, []);
  assert.equal(
    paths.some((path) => path.includes("obsolete")),
    false,
  );
});

test("watchlist filters and choice kinds are sent with every page request", async () => {
  const paths: string[] = [];
  const model = new Collections(
    api(async (path) => {
      paths.push(path);
      if (path === "/api/v1/libraries") return [];
      return { items: [], next_cursor: path.includes("cursor=") ? null : "next" };
    }),
  );
  await model.refresh();
  await model.filterWatchlist({ kind: "series", query: " Show ", available: true, sort: "title" });
  await model.more("watchlist");
  await model.search("Alpha", "music");
  await model.more("choices");
  assert.ok(
    paths.includes(
      "/api/v1/watchlist?kind=series&query=Show&available=true&sort=title&cursor=next",
    ),
  );
  assert.ok(paths.includes("/api/v1/collections/choices?kind=music&query=Alpha&cursor=next"));
  assert.equal(model.getSnapshot().choiceKind, "music");
});

test("entry pagination pins the revision and surfaces a concurrent edit", async () => {
  const paths: string[] = [];
  const model = new Collections(
    api(async (path) => {
      paths.push(path);
      if (path.includes("cursor=")) throw new Error("collection_changed");
      if (path.endsWith("/entries")) return { ...page("saved"), next_cursor: "entry" };
      return { items: [], next_cursor: null };
    }),
  );
  await model.select("saved");
  await assert.rejects(model.more("entries"), /collection_changed/);
  assert.ok(paths.includes("/api/v1/collections/saved/entries?revision=3&cursor=entry"));
  assert.equal(model.getSnapshot().loading, false);
});

test("watchlist writes update visible choices and never publish an obsolete profile response", async () => {
  const held = deferred<unknown>();
  const choice: CollectionChoice = {
    target: { type: "series", id: "show" },
    title: "Show",
    library_id: "library",
    protected: false,
    available: false,
    kind: "series",
    watchlisted: false,
  };
  let holding = false;
  const writes: unknown[] = [];
  const model = new Collections(
    api(async (path, method, body) => {
      if (method === "PUT") {
        writes.push(body);
        if (holding) return held.promise;
        return undefined;
      }
      if (path.startsWith("/api/v1/collections/choices"))
        return { items: [choice], next_cursor: null };
      return { items: [], next_cursor: null };
    }),
  );
  await model.search("");
  await model.watch({ type: "series", id: "show" }, true);
  assert.equal(model.getSnapshot().choices[0].watchlisted, true);
  assert.deepEqual(writes[0], { target: choice.target, saved: true });
  holding = true;
  const writing = model.watch({ type: "series", id: "show" }, false);
  model.clear();
  held.reject(new Error("Old private response"));
  await writing;
  assert.deepEqual(model.getSnapshot().choices, []);
  assert.deepEqual(model.getSnapshot().watchlist, []);
});

test("collection mutations send the selected revision and refresh the edited entries", async () => {
  const writes: unknown[] = [];
  let revision = 3;
  const model = new Collections(
    api(async (path, method, body) => {
      if (method === "POST") {
        writes.push(body);
        revision++;
        return collection("saved", revision);
      }
      if (path.endsWith("/entries"))
        return { ...page("saved"), collection: collection("saved", revision) };
      return { items: [], next_cursor: null };
    }),
  );
  await model.select("saved");
  const selections: (string | undefined)[] = [];
  const unsubscribe = model.subscribe(() => selections.push(model.getSnapshot().selected?.id));
  await model.edit({ type: "remove", entry_id: "entry" });
  unsubscribe();
  assert.ok(selections.length > 0);
  assert.ok(selections.every((id) => id === "saved"));
  assert.deepEqual(writes, [{ revision: 3, action: { type: "remove", entry_id: "entry" } }]);
  assert.equal(model.getSnapshot().selected?.revision, 4);
  assert.equal(model.getSnapshot().busy, false);
});

test("an edited collection reports a failed follow-up read rather than silently succeeding", async () => {
  let fail = false;
  const model = new Collections(
    api(async (path, method) => {
      if (method === "POST") {
        fail = true;
        return collection("saved", 4);
      }
      if (path.endsWith("/entries")) {
        if (fail) throw new Error("Reload failed");
        return page("saved");
      }
      return { items: [], next_cursor: null };
    }),
  );
  await model.select("saved");
  await assert.rejects(model.edit({ type: "remove", entry_id: "entry" }), /Reload failed/);
  assert.equal(model.getSnapshot().selected?.id, "saved");
  assert.equal(model.getSnapshot().entries.length, 1);
  assert.equal(model.getSnapshot().busy, false);
});
