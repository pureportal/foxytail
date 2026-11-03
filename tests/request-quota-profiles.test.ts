import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Api } from "../packages/sdk/src/index.ts";
import {
  RequestPolicyProfiles,
  requestPolicyProfileLabel,
} from "../packages/features/src/request-policy-profiles.ts";
import type {
  RequestPolicyProfile,
  RequestPolicyProfilePage,
} from "../packages/contracts/src/index.ts";

const own: RequestPolicyProfile = {
  id: "00000000-0000-4000-8000-999999999999",
  name: "Owner",
  account_name: "Owner",
};
const rows = Array.from({ length: 100 }, (_, index) => ({
  id: `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
  name: `Profile ${index}`,
  account_name: "Member",
}));
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { resolve, promise };
}
function fixture(handler: (query: URLSearchParams) => Promise<RequestPolicyProfilePage>) {
  const calls: URLSearchParams[] = [];
  const api = new Api("https://server.example", null, async (url) => {
    const query = new URL(url).searchParams;
    calls.push(query);
    const data = await handler(query);
    return { ok: true, status: 200, json: async () => structuredClone(data) };
  });
  return { model: new RequestPolicyProfiles(api, own), calls };
}

test("quota profile pages replace rows, retain their selected target and navigate backwards", async () => {
  const { model, calls } = fixture(async (query) =>
    query.has("cursor")
      ? { items: rows.slice(50), next_cursor: null }
      : { items: rows.slice(0, 50), next_cursor: "page-2" },
  );
  await model.refresh();
  model.select(rows[2].id);
  await model.next();
  assert.deepEqual(model.getSnapshot().items, rows.slice(50));
  assert.equal(model.getSnapshot().selected.id, rows[2].id);
  assert.equal(model.getSnapshot().hasPrevious, true);
  assert.equal(calls[1].get("cursor"), "page-2");
  assert.equal(calls[1].get("limit"), "50");
  await model.previous();
  assert.deepEqual(model.getSnapshot().items, rows.slice(0, 50));
  assert.equal(model.getSnapshot().hasPrevious, false);
  assert.throws(() => model.select("unknown"), /Refresh profiles/);
  model.clear();
});

test("later quota-profile searches win and clearing retires held pages", async () => {
  const held = deferred<RequestPolicyProfilePage>();
  const { model } = fixture(async (query) =>
    query.get("query") === "first" ? held.promise : { items: [rows[60]], next_cursor: null },
  );
  model.setSearch("first");
  const old = model.search();
  await setImmediate();
  model.setSearch("second");
  await model.search();
  held.resolve({ items: [rows[0]], next_cursor: "old-page" });
  await old;
  assert.equal(model.getSnapshot().query, "second");
  assert.deepEqual(model.getSnapshot().items, [rows[60]]);
  assert.equal(model.getSnapshot().nextCursor, null);
  const nextHeld = deferred<RequestPolicyProfilePage>();
  const pending = fixture(async () => nextHeld.promise);
  const loading = pending.model.refresh();
  await setImmediate();
  pending.model.clear();
  nextHeld.resolve({ items: [rows[0]], next_cursor: null });
  await loading;
  assert.deepEqual(pending.model.getSnapshot().items, []);
  assert.equal(pending.model.getSnapshot().selected.id, own.id);
  model.clear();
});

test("a failed next page preserves the old page and duplicate navigation sends one read", async () => {
  const held = deferred<RequestPolicyProfilePage>();
  let fail = true;
  const { model, calls } = fixture(async (query) => {
    if (!query.has("cursor")) return { items: rows.slice(0, 50), next_cursor: "page-2" };
    if (fail) throw new Error("Unavailable");
    return held.promise;
  });
  await model.refresh();
  await assert.rejects(model.next(), /Unavailable/);
  assert.deepEqual(model.getSnapshot().items, rows.slice(0, 50));
  assert.equal(model.getSnapshot().nextCursor, "page-2");
  assert.equal(model.getSnapshot().loading, false);
  fail = false;
  const next = model.next();
  await model.next();
  assert.equal(calls.length, 3);
  held.resolve({ items: rows.slice(50), next_cursor: null });
  await next;
  assert.deepEqual(model.getSnapshot().items, rows.slice(50));
  model.clear();
});

test("quota profile labels identify another account without repeating equal names", () => {
  assert.equal(requestPolicyProfileLabel(own), "Owner");
  assert.equal(requestPolicyProfileLabel(rows[0]), "Member / Profile 0");
});
