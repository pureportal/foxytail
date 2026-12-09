import assert from "node:assert/strict";
import test from "node:test";
import {
  Api,
  DeviceCredentials,
  parseDeviceCredential,
  type DeviceCredentialVault,
  type FetchOptions,
} from "../packages/sdk/src/index.ts";
import { credential, tokens, trustedRefreshTransport } from "./support/device-credential.ts";
import type { Identity } from "../packages/contracts/src/index.ts";

const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});
const identity: Identity = {
  session_id: credential().session_id,
  account_id: "00000000-0000-4000-8000-000000000003",
  profile_id: "00000000-0000-4000-8000-000000000004",
  permissions_version: "00000000-0000-4000-8000-000000000005",
  profile_name: "Viewer",
  admin: false,
  adult: true,
  child: false,
  pin: false,
  settings_approved: true,
  settings_until: new Date(Date.now() + 3_600_000).toISOString(),
  device_settings: "open",
  shared: false,
  age_limit: null,
  party: [],
  unlock_minutes: 15,
  unlocked: false,
  unlocked_until: null,
  server_time: new Date().toISOString(),
  csrf: "fixture",
};

function vault(value: string) {
  let stored: string | null = value;
  const writes: string[] = [];
  let failReplacement = false;
  const storage: DeviceCredentialVault = {
    read: async () => stored,
    replace: async (expected, value) => {
      if (failReplacement && !JSON.parse(value).refresh_request_id)
        throw new Error("Secure storage unavailable");
      if (stored !== expected) return false;
      stored = value;
      writes.push(value);
      return true;
    },
  };
  return {
    storage,
    writes,
    read: () => stored,
    remove: () => {
      stored = null;
    },
    failReplacement: (value: boolean) => {
      failReplacement = value;
    },
  };
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("loopback HTTP credentials require an explicit development opt-in and exclude remote HTTP", async () => {
  const pair = credential();
  const value = JSON.stringify(pair);
  const unused = async () => {
    throw new Error("Unexpected request");
  };
  for (const origin of ["http://127.0.0.1:43990", "http://localhost:43990", "http://[::1]:43990"]) {
    assert.throws(() => new DeviceCredentials(value, origin, unused), /HTTPS/);
    const accepted = new DeviceCredentials(value, origin, unused, undefined, true);
    assert.equal(await accepted.authorization(), pair.access_token);
    accepted.clear();
  }
  for (const origin of ["http://media.example", "http://10.10.0.1", "http://127.0.0.1.example"]) {
    assert.throws(() => new DeviceCredentials(value, origin, unused, undefined, true), /HTTPS/);
  }
});

test("a device access expiry rotates once across concurrent session clients before retrying their requests", async () => {
  const initial = JSON.stringify(credential());
  const storage = vault(initial);
  const replacement = credential({ access_token: "b".repeat(64), refresh_token: "d".repeat(64) });
  const gate = deferred<void>();
  const started = deferred<void>();
  let expire = false;
  let refreshes = 0;
  const api = new Api(
    "https://media.example",
    null,
    trustedRefreshTransport(async (url, options) => {
      if (url.endsWith("/oauth/token")) {
        refreshes++;
        assert.equal(options.credentials, "omit");
        assert.equal(options.redirect, "error");
        assert.equal(options.headers!.Authorization, undefined);
        const body = new URLSearchParams(options.body as string);
        assert.equal(body.get("grant_type"), "refresh_token");
        assert.equal(body.get("client_id"), "foxytail-tv");
        assert.equal(body.get("refresh_token"), JSON.parse(initial).refresh_token);
        assert.match(body.get("request_id")!, /^[a-f0-9-]{36}$/);
        started.resolve();
        await gate.promise;
        return reply(tokens(replacement));
      }
      if (expire && options.headers!.Authorization === `Bearer ${JSON.parse(initial).access_token}`)
        return reply({ error: "access_token_expired" }, 401);
      assert.equal(
        options.headers!.Authorization,
        `Bearer ${expire ? replacement.access_token : JSON.parse(initial).access_token}`,
      );
      return reply(identity);
    }),
  );
  await api.useDeviceCredential(initial, storage.storage);
  const clients = Array.from({ length: 16 }, () => api.sessionClient());
  expire = true;
  const pending = Promise.all(clients.map((client) => client.request("/api/v1/auth/me")));
  await started.promise;
  gate.resolve();
  await pending;
  assert.equal(refreshes, 1);
  assert.equal(storage.writes.length, 2);
  assert(JSON.parse(storage.writes[0]!).refresh_request_id);
  assert.equal(JSON.parse(storage.read()!).refresh_token, replacement.refresh_token);
  assert.equal(api.identity?.session_id, identity.session_id);
});

test("a lost refresh reply resumes after process recreation with the same durable request identity", async () => {
  const initial = credential();
  const storage = vault(JSON.stringify(initial));
  const replacement = credential({ access_token: "b".repeat(64), refresh_token: "d".repeat(64) });
  const bodies: string[] = [];
  const transport = async (_url: string, options: FetchOptions) => {
    bodies.push(options.body as string);
    if (bodies.length === 1) throw new TypeError("Lost reply");
    return reply(tokens(replacement));
  };
  const first = new DeviceCredentials(
    storage.read()!,
    "https://media.example",
    trustedRefreshTransport(transport),
    storage.storage,
  );
  await assert.rejects(first.authorization(initial.access_token), /Lost reply/);
  const pending = JSON.parse(storage.read()!);
  assert(pending.refresh_request_id);
  const restored = new DeviceCredentials(
    storage.read()!,
    "https://media.example",
    trustedRefreshTransport(transport),
    storage.storage,
  );
  assert.equal(await restored.authorization(), replacement.access_token);
  assert.equal(bodies[0], bodies[1]);
  assert.equal(storage.writes.length, 2);
  assert.equal(JSON.parse(storage.read()!).refresh_request_id, undefined);
});

test("failed rotated-credential storage keeps its prepared request recoverable without publishing the new access token", async () => {
  const initial = credential();
  const storage = vault(JSON.stringify(initial));
  storage.failReplacement(true);
  const replacement = credential({ access_token: "b".repeat(64), refresh_token: "d".repeat(64) });
  const bodies: string[] = [];
  const client = new DeviceCredentials(
    storage.read()!,
    "https://media.example",
    trustedRefreshTransport(async (_url, options) => {
      bodies.push(options.body as string);
      return reply(tokens(replacement));
    }),
    storage.storage,
  );
  await assert.rejects(client.authorization(initial.access_token), /Secure storage unavailable/);
  assert.equal(JSON.parse(client.snapshot()).access_token, initial.access_token);
  assert(JSON.parse(storage.read()!).refresh_request_id);
  storage.failReplacement(false);
  assert.equal(await client.authorization(), replacement.access_token);
  assert.equal(bodies[0], bodies[1]);
});

for (const clear of [true, false])
  test(`deleting a protected credential during rotation prevents its recreation${clear ? " after clearing the session" : ""}`, async () => {
    const initial = credential();
    const storage = vault(JSON.stringify(initial));
    const started = deferred<void>();
    const gate = deferred<void>();
    const client = new DeviceCredentials(
      storage.read()!,
      "https://media.example",
      trustedRefreshTransport(async () => {
        started.resolve();
        await gate.promise;
        return reply(
          tokens(credential({ access_token: "b".repeat(64), refresh_token: "d".repeat(64) })),
        );
      }),
      storage.storage,
    );
    const pending = client.authorization(initial.access_token);
    await started.promise;
    storage.remove();
    if (clear) client.clear();
    gate.resolve();
    await assert.rejects(pending, { code: clear ? "session_changed" : "sign_in_required" });
    assert.equal(storage.read(), null);
    assert.equal(storage.writes.length, 1);
  });

test("independent refreshers agree on one prepared request through protected-storage compare and replace", async () => {
  const initial = credential();
  const storage = vault(JSON.stringify(initial));
  const requests: string[] = [];
  const replacement = credential({ access_token: "b".repeat(64), refresh_token: "d".repeat(64) });
  const transport = async (_url: string, options: FetchOptions) => {
    requests.push(options.body as string);
    return reply(tokens(replacement));
  };
  const clients = Array.from(
    { length: 2 },
    () =>
      new DeviceCredentials(
        storage.read()!,
        "https://media.example",
        trustedRefreshTransport(transport),
        storage.storage,
      ),
  );
  assert.deepEqual(
    await Promise.all(clients.map((client) => client.authorization(initial.access_token))),
    [replacement.access_token, replacement.access_token],
  );
  assert.equal(
    new Set(requests.map((body) => new URLSearchParams(body).get("request_id"))).size,
    1,
  );
  assert.equal(JSON.parse(storage.read()!).refresh_token, replacement.refresh_token);
});

test("rejected refresh credentials invalidate the authenticated API and its shared client scopes", async () => {
  const initial = credential();
  let revoke = false;
  const invalidations: string[] = [];
  const api = new Api(
    "https://media.example",
    null,
    trustedRefreshTransport(async (url) =>
      url.endsWith("/oauth/token")
        ? reply({ error: "invalid_grant" }, 400)
        : revoke
          ? reply({ error: "access_token_expired" }, 401)
          : reply(identity),
    ),
  );
  await api.useDeviceCredential(JSON.stringify(initial));
  api.subscribeSessionInvalidation((reason) => invalidations.push(reason));
  const child = api.sessionClient();
  revoke = true;
  await assert.rejects(child.request("/api/v1/auth/me"), { code: "sign_in_required" });
  assert.equal(api.identity, null);
  assert.deepEqual(invalidations, ["expired"]);
});

test("credential parsing rejects bare tokens, swapped servers, unknown fields and malformed refresh references", () => {
  const input = credential();
  assert.deepEqual(parseDeviceCredential(JSON.stringify(input), input.server_id), input);
  for (const value of [
    input.access_token,
    JSON.stringify({ ...input, refresh_token: "A".repeat(64) }),
    JSON.stringify({ ...input, refresh_request_id: null }),
    JSON.stringify({ ...input, server_time: "1" }),
    JSON.stringify({ ...input, access_expires_at: input.server_time }),
    JSON.stringify({ ...input, extra: true }),
    JSON.stringify({ ...input, client_id: "foxytail-web" }),
    " ".repeat(4097),
  ])
    assert.throws(() => parseDeviceCredential(value), { code: "invalid_device_credential" });
  assert.throws(() => parseDeviceCredential(JSON.stringify(input), identity.account_id), {
    code: "invalid_device_credential",
  });
});

test("a stalled refresh is aborted inside its request deadline while retaining the prepared recovery key", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const initial = credential();
  const storage = vault(JSON.stringify(initial));
  const started = deferred<void>();
  const client = new DeviceCredentials(
    storage.read()!,
    "https://media.example",
    trustedRefreshTransport(async (_url, options) => {
      started.resolve();
      return new Promise<never>((_resolve, reject) =>
        options.signal!.addEventListener(
          "abort",
          () => reject(new DOMException("Request timed out", "AbortError")),
          { once: true },
        ),
      );
    }),
    storage.storage,
  );
  const pending = client.authorization(initial.access_token);
  await started.promise;
  context.mock.timers.tick(20_000);
  await assert.rejects(pending, { name: "AbortError" });
  assert(JSON.parse(storage.read()!).refresh_request_id);
  assert.equal(storage.writes.length, 1);
});

test("a changed installation is rejected before a refresh credential is sent", async () => {
  const initial = credential();
  const requests: { url: string; options: FetchOptions }[] = [];
  const client = new DeviceCredentials(
    JSON.stringify(initial),
    "https://media.example",
    async (url, options) => {
      requests.push({ url, options });
      return reply({ server_id: identity.account_id, api_version: "1" });
    },
  );
  await assert.rejects(client.authorization(initial.access_token), { code: "server_mismatch" });
  assert.equal(requests.length, 1);
  assert(requests[0]!.url.endsWith("/.well-known/media-platform"));
  assert.equal(requests[0]!.options.headers?.Authorization, undefined);
  assert.equal(requests[0]!.options.body, undefined);
});

test("a superseded refresh reply adopts the newer protected credential without revoking it", async () => {
  const initial = credential();
  const storage = vault(JSON.stringify(initial));
  const replacement = credential({ access_token: "b".repeat(64), refresh_token: "d".repeat(64) });
  let calls = 0;
  const client = new DeviceCredentials(
    storage.read()!,
    "https://media.example",
    trustedRefreshTransport(async () => {
      calls++;
      assert(await storage.storage.replace(storage.read()!, JSON.stringify(replacement)));
      return reply({ error: "invalid_grant" }, 400);
    }),
    storage.storage,
  );
  assert.equal(await client.authorization(initial.access_token), replacement.access_token);
  assert.equal(calls, 1);
  assert.equal(JSON.parse(storage.read()!).refresh_token, replacement.refresh_token);
});
