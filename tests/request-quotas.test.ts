import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { Api, ApiError } from "../packages/sdk/src/index.ts";
import { RequestPolicyEditor } from "../packages/features/src/request-policy.ts";
import { requestQuotaMessage } from "../packages/features/src/request-quota-usage.ts";
import type { RequestPolicy, RequestQuotaUsage } from "../packages/contracts/src/index.ts";

const profile = "00000000-0000-4000-8000-000000000001";
const policy: RequestPolicy = {
  profile_id: profile,
  protected: false,
  daily_limit: null,
  auto_approve: false,
  revision: 1,
};
type Call = { path: string; method: string; body: unknown };

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function fixture(handler?: (call: Call) => Promise<RequestPolicy>, protectedRequests = false) {
  const calls: Call[] = [];
  const api = new Api("https://server.example", null, async (url, options) => {
    const parsed = new URL(url);
    const call = {
      path: parsed.pathname + parsed.search,
      method: options.method ?? "GET",
      body: options.body ? JSON.parse(options.body as string) : undefined,
    };
    calls.push(call);
    const value = handler ? await handler(call) : policy;
    return { ok: true, status: 200, json: async () => structuredClone(value) };
  });
  return { model: new RequestPolicyEditor(api, profile, protectedRequests), calls };
}

test("quota editing validates limits and writes the explicit target, scope and revision", async () => {
  const { model, calls } = fixture(
    async (call) => (call.method === "PUT" ? { ...policy, daily_limit: 0, revision: 2 } : policy),
    true,
  );
  await model.refresh();
  assert.equal(model.getSnapshot().dirty, false);
  assert.equal(model.getSnapshot().canSave, false);
  model.setUnlimited(false);
  for (const invalid of ["", "-1", "1.5", "10001", "Infinity", "invalid"]) {
    model.setLimit(invalid);
    assert.equal(model.getSnapshot().dirty, true);
    assert.equal(model.getSnapshot().canSave, false);
  }
  model.setLimit("0");
  assert.equal(model.getSnapshot().canSave, true);
  assert.equal(await model.save(), true);
  assert.equal(model.getSnapshot().dirty, false);
  const writes = calls.filter((call) => call.method === "PUT");
  assert.equal(writes.length, 1);
  assert.equal(writes[0].path, `/api/v1/profiles/${profile}/request-policy?protected=true`);
  assert.deepEqual(writes[0].body, { revision: 1, daily_limit: 0, auto_approve: false });
  assert.equal(await model.save(), false);
  assert.equal(model.getSnapshot().canSave, false);
  model.clear();
});

test("an approval-only change saves with its unchanged quota", async () => {
  const { model, calls } = fixture(async (call) =>
    call.method === "PUT" ? { ...policy, auto_approve: true, revision: 2 } : policy,
  );
  await model.refresh();
  model.setAutoApprove(true);
  assert.equal(model.getSnapshot().dirty, true);
  assert.equal(model.getSnapshot().canSave, true);
  assert.equal(await model.save(), true);
  assert.deepEqual(calls.at(-1)?.body, { revision: 1, daily_limit: null, auto_approve: true });
  assert.equal(model.getSnapshot().autoApprove, true);
  assert.equal(model.getSnapshot().canSave, false);
  assert.equal(model.getSnapshot().dirty, false);
  model.setAutoApprove(false);
  assert.equal(model.getSnapshot().canSave, true);
  model.setAutoApprove(true);
  assert.equal(model.getSnapshot().dirty, false);
  model.setUnlimited(false);
  model.setLimit("");
  assert.equal(model.getSnapshot().canSave, false);
  assert.equal(model.getSnapshot().dirty, true);
  model.clear();
});

test("a conflicting policy write preserves both drafts until an explicit reload", async () => {
  let current = policy;
  const { model, calls } = fixture(async (call) => {
    if (call.method === "PUT") throw new ApiError("request_policy_changed", 409);
    return current;
  });
  await model.refresh();
  model.setUnlimited(false);
  model.setLimit("6");
  model.setAutoApprove(true);
  current = { ...policy, daily_limit: 4, revision: 2 };
  await assert.rejects(
    model.save(),
    (error) => error instanceof ApiError && error.code === "request_policy_changed",
  );
  assert.equal(model.getSnapshot().limit, "6");
  assert.equal(model.getSnapshot().autoApprove, true);
  assert.equal(model.getSnapshot().saving, false);
  assert.equal(model.getSnapshot().dirty, true);
  assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
  await model.refresh();
  assert.equal(model.getSnapshot().limit, "4");
  assert.equal(model.getSnapshot().autoApprove, false);
  assert.equal(model.getSnapshot().policy?.revision, 2);
  assert.equal(model.getSnapshot().canSave, false);
  assert.equal(model.getSnapshot().dirty, false);
  model.clear();
});

test("clearing a held quota read retires it and permits a fresh load", async () => {
  const held = deferred<RequestPolicy>();
  let reads = 0;
  const { model } = fixture(async () =>
    ++reads === 1 ? held.promise : { ...policy, daily_limit: 5, revision: 3 },
  );
  const old = model.refresh();
  await setImmediate();
  model.clear();
  await model.refresh();
  held.resolve({ ...policy, daily_limit: 1, revision: 2 });
  await old;
  assert.equal(model.getSnapshot().limit, "5");
  assert.equal(model.getSnapshot().policy?.revision, 3);
  assert.equal(model.getSnapshot().loading, false);
  model.clear();
});

test("pending quota saves reject duplicate clicks and cannot repopulate a retired editor", async () => {
  const held = deferred<RequestPolicy>();
  const { model, calls } = fixture(async (call) => (call.method === "PUT" ? held.promise : policy));
  await model.refresh();
  model.setUnlimited(false);
  model.setLimit("2");
  const saving = model.save();
  assert.equal(model.getSnapshot().dirty, true);
  assert.equal(await model.save(), false);
  assert.equal(model.getSnapshot().canSave, false);
  model.clear();
  held.resolve({ ...policy, daily_limit: 2, revision: 2 });
  assert.equal(await saving, false);
  assert.equal(model.getSnapshot().policy, null);
  assert.equal(model.getSnapshot().dirty, false);
  assert.equal(calls.filter((call) => call.method === "PUT").length, 1);
});

test("quota status omits unlimited budgets and shows the current finite state", () => {
  const usage: RequestQuotaUsage = {
    policy,
    used: 0,
    remaining: null,
    next_available_at: null,
    server_time: "2026-10-18T00:00:00Z",
  };
  assert.equal(requestQuotaMessage(null), null);
  assert.equal(requestQuotaMessage(usage), null);
  assert.equal(
    requestQuotaMessage({ ...usage, policy: { ...policy, daily_limit: 0 }, remaining: 0 }),
    "New requests are disabled for this profile.",
  );
  assert.equal(
    requestQuotaMessage({ ...usage, policy: { ...policy, daily_limit: 3 }, used: 1, remaining: 2 }),
    "2 of 3 new requests remaining",
  );
  assert.match(
    requestQuotaMessage({
      ...usage,
      policy: { ...policy, daily_limit: 3 },
      used: 3,
      remaining: 0,
      next_available_at: "2026-10-19T00:00:00Z",
    })!,
    /^New requests available /,
  );
});
