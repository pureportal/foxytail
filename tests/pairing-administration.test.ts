import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Api, ApiError } from "../packages/sdk/src/index.ts";
import {
  PairingAdministration,
  pairingPolicyChanged,
  pairingPolicyConsequence,
} from "../packages/features/src/pairing-administration.ts";
import type { components } from "../packages/contracts/src/index.ts";

type Policy = components["schemas"]["PairingPolicy"];
type Entry = components["schemas"]["PairingEvent"];
type Call = { path: string; method: string; body: unknown };
const owner = "00000000-0000-4000-8000-000000000001";
const other = "00000000-0000-4000-8000-000000000002";
const policy: Policy = { enabled: true, revision: 1, approvers: { mode: "all" } };
const accounts = [{ id: owner, username: "Owner", adult: true, admin: true }];
const accountPage = { items: accounts, nextCursor: null };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function fixture(handler?: (call: Call) => Promise<unknown>) {
  const calls: Call[] = [];
  const api = new Api("https://server.example", null, async (url, options) => {
    const parsed = new URL(url);
    const call = {
      path: parsed.pathname + parsed.search,
      method: options.method ?? "GET",
      body: options.body ? (JSON.parse(options.body as string) as unknown) : undefined,
    };
    calls.push(call);
    const value = handler
      ? await handler(call)
      : call.path.startsWith("/api/v1/accounts")
        ? accountPage
        : policy;
    return { ok: true, status: 200, json: async () => structuredClone(value) };
  });
  const model = new PairingAdministration(api);
  return { model, calls };
}

function entry(id: string): Entry {
  return {
    id,
    pairingId: owner,
    event: "started",
    deviceName: "TV",
    accountName: null,
    profileName: null,
    actorName: null,
    actorProfileName: null,
    occurredAt: "2026-10-17T12:00:00Z",
  };
}

test("pairing policy distinguishes restrictions from reordered or broadened account choices", () => {
  assert.equal(
    pairingPolicyConsequence(policy, { ...policy, enabled: false }),
    "Stop new pairing and cancel pending device codes?",
  );
  const selected: Policy = {
    ...policy,
    approvers: { mode: "selected", accountIds: [owner, other] },
  };
  assert.equal(
    pairingPolicyChanged(selected, {
      ...selected,
      approvers: { mode: "selected", accountIds: [other, owner] },
    }),
    false,
  );
  assert.equal(pairingPolicyConsequence(selected, policy), null);
  assert.equal(
    pairingPolicyConsequence(selected, {
      ...selected,
      approvers: { mode: "selected", accountIds: [owner] },
    }),
    "Cancel pending approvals for accounts outside this list?",
  );
  assert.equal(pairingPolicyConsequence({ ...policy, enabled: false }, policy), null);
});

test("administration loads actual settings and accounts without requesting history", async () => {
  const { model, calls } = fixture();
  await model.refresh();
  assert.deepEqual(model.getSnapshot().policy, policy);
  assert.deepEqual(model.getSnapshot().accounts, accounts);
  assert.equal(calls.length, 2);
  assert.equal(model.getSnapshot().historyVisible, false);
  assert.equal(model.getSnapshot().loading, false);
  model.clear();
});

test("declining a restrictive change sends no policy write", async () => {
  const { model, calls } = fixture();
  await model.refresh();
  assert.equal(await model.save({ ...policy, enabled: false }, async () => false), false);
  assert(!calls.some((call) => call.method === "PUT"));
  assert.equal(model.getSnapshot().policy?.enabled, true);
  assert.equal(model.getSnapshot().saving, false);
});

test("clearing the scope retires a late confirmation and permits a fresh load", async () => {
  const confirmation = deferred<boolean>();
  const { model, calls } = fixture();
  await model.refresh();
  const saving = model.save({ ...policy, enabled: false }, () => confirmation.promise);
  assert.equal(model.getSnapshot().saving, true);
  model.clear();
  await model.refresh();
  confirmation.resolve(true);
  assert.equal(await saving, false);
  assert(!calls.some((call) => call.method === "PUT"));
  assert.equal(model.getSnapshot().policy?.enabled, true);
});

test("saving holds concurrent actions and preserves the reviewed account list", async () => {
  const confirmation = deferred<boolean>();
  const { model, calls } = fixture(async (call) =>
    call.path.startsWith("/api/v1/accounts")
      ? accountPage
      : call.method === "PUT"
        ? { ...(call.body as Policy), revision: 2 }
        : policy,
  );
  await model.refresh();
  const ids = [owner];
  const draft = { enabled: true, approvers: { mode: "selected" as const, accountIds: ids } };
  const saving = model.save(draft, () => confirmation.promise);
  ids.push(other);
  assert.equal(await model.save({ ...policy, enabled: false }, async () => true), false);
  confirmation.resolve(true);
  assert.equal(await saving, true);
  const writes = calls.filter((call) => call.method === "PUT");
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0]!.body, {
    enabled: true,
    revision: 1,
    approvers: { mode: "selected", accountIds: [owner] },
  });
  assert.equal(model.getSnapshot().policy?.revision, 2);
});

test("a stale save retains the server snapshot and reports a refresh requirement", async () => {
  const { model } = fixture(async (call) => {
    if (call.method === "PUT") throw new ApiError("pairing_policy_changed", 409);
    return call.path.startsWith("/api/v1/accounts") ? accountPage : policy;
  });
  await model.refresh();
  await assert.rejects(
    model.save({ ...policy, enabled: false }, async () => true),
    (error) => error instanceof ApiError && error.code === "pairing_policy_changed",
  );
  assert.deepEqual(model.getSnapshot().policy, policy);
  assert.equal(model.getSnapshot().saving, false);
});

test("history is lazy, paged and removed when its scope is cleared", async () => {
  const { model, calls } = fixture(async (call) => {
    if (call.path.includes("pairing-events"))
      return call.path.includes("cursor=")
        ? { items: [entry("1")], nextCursor: null }
        : { items: [entry("2")], nextCursor: "2" };
    return call.path.startsWith("/api/v1/accounts") ? accountPage : policy;
  });
  await model.refresh();
  await model.showHistory(true);
  await model.loadHistory(true);
  assert.deepEqual(
    model.getSnapshot().history.map((row) => row.id),
    ["2", "1"],
  );
  assert.equal(model.getSnapshot().nextCursor, null);
  assert.equal(calls.filter((call) => call.path.includes("pairing-events")).length, 2);
  model.clear();
  assert.deepEqual(model.getSnapshot().history, []);
  assert.equal(model.getSnapshot().historyVisible, false);
});

test("a retired load cannot replace a newer policy snapshot", async () => {
  const old = deferred<Policy>();
  let reads = 0;
  const { model } = fixture(async (call) =>
    call.path.startsWith("/api/v1/accounts")
      ? accountPage
      : ++reads === 1
        ? old.promise
        : { ...policy, revision: 2 },
  );
  const loading = model.refresh();
  await setImmediate();
  model.clear();
  await model.refresh();
  old.resolve(policy);
  await loading;
  assert.equal(model.getSnapshot().policy?.revision, 2);
});
