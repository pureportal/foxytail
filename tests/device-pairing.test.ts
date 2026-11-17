import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { setImmediate } from "node:timers/promises";
import { Api, ApiError } from "../packages/sdk/src/index.ts";
import { DevicePairing } from "../packages/features/src/device-pairing.ts";
import type { PairingChallenge } from "../packages/contracts/src/index.ts";
import { credential } from "./support/device-credential.ts";

const challenge: PairingChallenge = {
  server_id: "00000000-0000-4000-8000-000000000001",
  device_code: "b".repeat(64),
  user_code: "ABCDEF12",
  verification_uri: "https://media.example/activate",
  interval: 5,
  expires_at: "2030-01-01T00:00:00Z",
};
const approved = {
  ...credential(),
  status: "approved",
  server_id: challenge.server_id,
  access_token: "a".repeat(64),
};
type Reply = { code: number; body: unknown };
const reply = (body: unknown, code = 200): Reply => ({ body, code });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function fixture(context: TestContext, replies: (Reply | Error | Promise<Reply>)[]) {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  let polls = 0;
  const api = new Api("https://media.example", null, async () => {
    polls++;
    const next = replies.shift();
    if (!next) throw new Error("Unexpected authorization poll");
    if (next instanceof Error) throw next;
    const result = await next;
    return { ok: result.code < 400, status: result.code, json: async () => result.body };
  });
  const flow = new DevicePairing();
  context.after(() => flow.clear());
  return { api, flow, polls: () => polls };
}

test("cancellation is serialized and retires polling before the server acknowledges it", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const response = deferred<void>();
  let requests = 0;
  const api = new Api("https://media.example", null, async (url, options) => {
    assert.equal(url, "https://media.example/api/v1/auth/device/cancel");
    assert.equal(options.keepalive, true);
    assert.deepEqual(JSON.parse(options.body as string), { device_code: challenge.device_code });
    requests++;
    await response.promise;
    return { ok: true, status: 204, json: async () => undefined };
  });
  const flow = new DevicePairing();
  context.after(() => flow.clear());
  flow.start(
    api,
    challenge,
    async () => assert.fail("Cancelled authorization was saved"),
    () => true,
  );
  const cancelling = flow.cancel();
  assert.equal(flow.cancel(), cancelling);
  assert.equal(flow.getSnapshot().phase, "cancelling");
  await advance(context, 60000);
  assert.equal(requests, 1);
  response.resolve();
  await cancelling;
  assert.equal(flow.getSnapshot().phase, "cancelled");
  assert.equal(flow.getSnapshot().error, null);
});

test("failed cancellation retains only a retryable private challenge and cannot save late approval", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const response = deferred<Reply>();
  let cancellations = 0;
  let saves = 0;
  const api = new Api("https://media.example", null, async (url) => {
    if (url.endsWith("/cancel")) {
      if (++cancellations === 1) throw new TypeError("Offline");
      return { ok: true, status: 204, json: async () => undefined };
    }
    const result = await response.promise;
    return { ok: true, status: result.code, json: async () => result.body };
  });
  const flow = new DevicePairing();
  context.after(() => flow.clear());
  flow.start(
    api,
    challenge,
    async () => {
      saves++;
    },
    () => true,
  );
  await advance(context, 5000);
  await assert.rejects(flow.cancel(), TypeError);
  assert.equal(flow.getSnapshot().phase, "cancel_retry");
  assert(!JSON.stringify(flow.getSnapshot()).includes(challenge.device_code));
  response.resolve(reply(approved));
  await setImmediate();
  await flow.retry();
  assert.equal(saves, 0);
  await flow.cancel();
  assert.equal(cancellations, 2);
  assert.equal(flow.getSnapshot().phase, "cancelled");
});

test("cancellation cannot race the durable credential write", async (context) => {
  const stored = deferred<void>();
  const { api, flow, polls } = fixture(context, [reply(approved)]);
  flow.start(
    api,
    challenge,
    async (_, beginSave) => {
      assert(beginSave());
      await stored.promise;
    },
    () => true,
  );
  await advance(context, 5000);
  await assert.rejects(flow.cancel(), /finish saving/);
  assert.equal(flow.getSnapshot().phase, "saving");
  assert.equal(polls(), 1);
  stored.resolve();
  await setImmediate();
  assert.equal(flow.getSnapshot().phase, "complete");
  await flow.cancel();
  assert.equal(polls(), 1);
});

test("a server-cancelled challenge terminates without saving a credential", async (context) => {
  const { api, flow, polls } = fixture(context, [reply({ status: "cancelled" })]);
  flow.start(
    api,
    challenge,
    async () => assert.fail("Cancelled authorization was saved"),
    () => true,
  );
  await advance(context, 5000);
  assert.equal(flow.getSnapshot().phase, "cancelled");
  await advance(context, 60000);
  assert.equal(polls(), 1);
});

async function advance(context: TestContext, milliseconds: number) {
  context.mock.timers.tick(milliseconds);
  await setImmediate();
}

test("pairing honors its interval and keeps pending requests serialized", async (context) => {
  const pending = deferred<Reply>();
  const { api, flow, polls } = fixture(context, [pending.promise, reply({ status: "pending" })]);
  flow.start(
    api,
    challenge,
    async () => assert.fail("Pending authorization was committed"),
    () => true,
  );
  await advance(context, 4999);
  assert.equal(polls(), 0);
  await advance(context, 1);
  assert.equal(polls(), 1);
  await advance(context, 60000);
  assert.equal(polls(), 1);
  pending.resolve(reply({ status: "pending" }));
  await setImmediate();
  await advance(context, 4999);
  assert.equal(polls(), 1);
  await advance(context, 1);
  assert.equal(polls(), 2);
});

test("slow_down increases all following intervals by five seconds", async (context) => {
  const { api, flow, polls } = fixture(context, [
    reply({ error: "slow_down" }, 429),
    reply({ status: "pending" }),
    reply({ status: "pending" }),
  ]);
  flow.start(
    api,
    challenge,
    async () => {},
    () => true,
  );
  await advance(context, 5000);
  await advance(context, 9999);
  assert.equal(polls(), 1);
  await advance(context, 1);
  assert.equal(polls(), 2);
  await advance(context, 9999);
  assert.equal(polls(), 2);
  await advance(context, 1);
  assert.equal(polls(), 3);
});

test("network and service failures back off and a successful pending reply clears their error", async (context) => {
  const { api, flow, polls } = fixture(context, [
    new TypeError("Unavailable"),
    reply({ error: "unavailable" }, 503),
    reply({ status: "pending" }),
    reply({ status: "pending" }),
  ]);
  flow.start(
    api,
    challenge,
    async () => {},
    () => true,
  );
  await advance(context, 5000);
  assert.equal(flow.getSnapshot().phase, "waiting");
  assert(flow.getSnapshot().error instanceof TypeError);
  await advance(context, 10000);
  assert.equal(polls(), 2);
  await advance(context, 19999);
  assert.equal(polls(), 2);
  await advance(context, 1);
  assert.equal(polls(), 3);
  assert.equal(flow.getSnapshot().error, null);
  await advance(context, 5000);
  assert.equal(polls(), 4);
});

test("failed credential persistence retries the received approval without redeeming its code again", async (context) => {
  const { api, flow, polls } = fixture(context, [reply(approved)]);
  const tokens: string[] = [];
  flow.start(
    api,
    challenge,
    async ({ token }, beginSave) => {
      assert(beginSave());
      tokens.push(token);
      if (tokens.length === 1) throw new Error("Secure storage is unavailable");
    },
    () => true,
  );
  await advance(context, 5000);
  assert.equal(flow.getSnapshot().phase, "retry");
  await advance(context, 600000);
  assert.equal(polls(), 1);
  await flow.retry();
  assert.equal(tokens.length, 2);
  assert(tokens.every((token) => JSON.parse(token).access_token === approved.access_token));
  assert.equal(polls(), 1);
  assert.equal(flow.getSnapshot().phase, "complete");
});

test("a held persistence attempt cannot be duplicated by repeated retry actions", async (context) => {
  const { api, flow } = fixture(context, [reply(approved)]);
  const held = deferred<void>();
  let writes = 0;
  flow.start(
    api,
    challenge,
    async (_authorization, beginSave) => {
      assert(beginSave());
      writes++;
      if (writes === 1) throw new Error("Retry storage");
      await held.promise;
    },
    () => true,
  );
  await advance(context, 5000);
  const first = flow.retry();
  await flow.retry();
  await flow.retry();
  assert.equal(writes, 2);
  assert.equal(flow.getSnapshot().phase, "saving");
  held.resolve();
  await first;
  assert.equal(flow.getSnapshot().phase, "complete");
});

test("clearing or retiring a pending reply prevents credential writes and further polls", async (context) => {
  const pending = deferred<Reply>();
  const { api, flow, polls } = fixture(context, [pending.promise]);
  let active = true;
  let writes = 0;
  flow.start(
    api,
    challenge,
    async () => {
      writes++;
    },
    () => active,
  );
  await advance(context, 5000);
  active = false;
  pending.resolve(reply(approved));
  await setImmediate();
  flow.clear();
  await advance(context, 600000);
  assert.equal(writes, 0);
  assert.equal(polls(), 1);
  assert.equal(flow.getSnapshot().phase, "idle");
});

test("clearing an unpolled attempt removes its scheduled request", async (context) => {
  const { api, flow, polls } = fixture(context, []);
  flow.start(
    api,
    challenge,
    async () => {},
    () => true,
  );
  flow.clear();
  await advance(context, 600000);
  assert.equal(polls(), 0);
});

test("a replacement attempt rejects a late approval from its predecessor", async (context) => {
  const old = deferred<Reply>();
  const { api, flow, polls } = fixture(context, [old.promise, reply(approved)]);
  let previousWrites = 0;
  let currentWrites = 0;
  flow.start(
    api,
    challenge,
    async () => {
      previousWrites++;
    },
    () => true,
  );
  await advance(context, 5000);
  flow.start(
    api,
    { ...challenge, device_code: "c".repeat(64) },
    async () => {
      currentWrites++;
    },
    () => true,
  );
  old.resolve(reply(approved));
  await setImmediate();
  await advance(context, 5000);
  assert.equal(previousWrites, 0);
  assert.equal(currentWrites, 1);
  assert.equal(polls(), 2);
});

test("denial, expiration and malformed responses stop polling without persisting access", async (context) => {
  const { api, flow, polls } = fixture(context, [
    reply({ status: "denied" }),
    reply({ error: "expired_token" }, 400),
    reply({ ...approved, server_id: "another" }),
    reply({ ...approved, access_token: "invalid" }),
    reply({ status: "unexpected" }),
  ]);
  for (const phase of ["denied", "expired", "failed", "failed", "failed"]) {
    flow.start(
      api,
      challenge,
      async () => assert.fail("Rejected authorization was persisted"),
      () => true,
    );
    await advance(context, 5000);
    assert.equal(flow.getSnapshot().phase, phase);
  }
  await advance(context, 600000);
  assert.equal(polls(), 5);
});

test("a revoked approved token is discarded instead of offering a storage retry", async (context) => {
  const { api, flow, polls } = fixture(context, [reply(approved)]);
  let writes = 0;
  flow.start(
    api,
    challenge,
    async () => {
      writes++;
      throw new ApiError("sign_in_required", 401);
    },
    () => true,
  );
  await advance(context, 5000);
  assert.equal(flow.getSnapshot().phase, "failed");
  await flow.retry();
  assert.equal(writes, 1);
  assert.equal(polls(), 1);
});

test("a retired network preparation cannot enter credential storage", async (context) => {
  const { api, flow } = fixture(context, [reply(approved)]);
  const preparing = deferred<void>();
  let writes = 0;
  flow.start(
    api,
    challenge,
    async (_authorization, beginSave) => {
      await preparing.promise;
      if (beginSave()) writes++;
    },
    () => true,
  );
  await advance(context, 5000);
  assert.equal(flow.getSnapshot().phase, "connecting");
  flow.clear();
  preparing.resolve();
  await setImmediate();
  assert.equal(writes, 0);
  assert.equal(flow.getSnapshot().phase, "idle");
});

test("a reachable throttled server clears an obsolete network failure", async (context) => {
  const { api, flow } = fixture(context, [
    new TypeError("Unavailable"),
    reply({ error: "slow_down" }, 429),
  ]);
  flow.start(
    api,
    challenge,
    async () => {},
    () => true,
  );
  await advance(context, 5000);
  assert(flow.getSnapshot().error instanceof TypeError);
  await advance(context, 10000);
  assert.equal(flow.getSnapshot().phase, "waiting");
  assert.equal(flow.getSnapshot().error, null);
});
