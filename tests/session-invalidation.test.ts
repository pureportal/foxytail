import assert from "node:assert/strict";
import test from "node:test";
import type { Identity } from "../packages/contracts/src/index.ts";
import { Api, type FetchOptions, type Transport } from "../packages/sdk/src/index.ts";

const identity: Identity = {
  account_id: "00000000-0000-4000-8000-000000000001",
  profile_id: "00000000-0000-4000-8000-000000000002",
  session_id: "00000000-0000-4000-8000-000000000003",
  username: "fixture",
  profile_name: "Fixture",
  admin: false,
  adult: true,
  unlocked: false,
  unlocked_until: null,
  permissions_version: "00000000-0000-4000-8000-000000000004",
  server_time: "2026-10-16T00:00:00Z",
  csrf: "fixture-csrf",
};
const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});

test("adopting a saved device credential relocks its previous protected scope", async () => {
  const paths: string[] = [];
  let unlocked = true;
  const api = new Api("https://media.example", null, async (url, options) => {
    paths.push(new URL(url).pathname);
    assert.equal(options.headers!.Authorization, "Bearer saved-token");
    if (url.endsWith("/protected/lock")) {
      unlocked = false;
      return reply(null, 204);
    }
    return reply({
      ...identity,
      unlocked,
      unlocked_until: unlocked ? "2026-10-16T00:15:00Z" : null,
    });
  });
  const restored = await api.useDeviceSession("saved-token");
  assert.equal(restored.unlocked, false);
  assert.equal(api.unlockRemainingMillis(), 0);
  assert.deepEqual(paths, ["/api/v1/auth/me", "/api/v1/protected/lock", "/api/v1/auth/me"]);
});

test("a rejected protected lock does not adopt the saved credential", async () => {
  const requests: FetchOptions[] = [];
  const api = new Api("https://media.example", null, async (url, options) => {
    requests.push(options);
    return url.endsWith("/protected/lock")
      ? reply({ error: "fixture_unavailable" }, 503)
      : reply({ ...identity, unlocked: true, unlocked_until: "2026-10-16T00:15:00Z" });
  });
  await assert.rejects(api.useDeviceSession("saved-token"), { status: 503 });
  assert.equal(api.identity, null);
  await api.request("/api/v1/auth/me");
  assert.equal(requests.at(-1)!.headers!.Authorization, undefined);
});

test("an old credential lock cannot clear or relock a replacement session", async () => {
  let release!: (value: ReturnType<typeof reply>) => void;
  const held = new Promise<ReturnType<typeof reply>>((resolve) => {
    release = resolve;
  });
  let locked!: () => void;
  const started = new Promise<void>((resolve) => {
    locked = resolve;
  });
  const tokens: Array<string | undefined> = [];
  const api = new Api("https://media.example", null, async (url, options) => {
    tokens.push(options.headers!.Authorization);
    if (url.endsWith("/protected/lock")) {
      locked();
      return held;
    }
    return reply(
      options.headers!.Authorization === "Bearer first-token"
        ? { ...identity, unlocked: true, unlocked_until: "2026-10-16T00:15:00Z" }
        : { ...identity, session_id: "00000000-0000-4000-8000-000000000005" },
    );
  });
  const previous = api.useDeviceSession("first-token");
  await started;
  const current = await api.useDeviceSession("second-token");
  release(reply(null, 204));
  await assert.rejects(previous, { code: "session_changed" });
  assert.equal(api.identity?.session_id, current.session_id);
  assert.deepEqual(tokens, ["Bearer first-token", "Bearer first-token", "Bearer second-token"]);
});

test("a server that retains an elevated credential after locking is rejected", async () => {
  const api = new Api("https://media.example", null, async (url) =>
    url.endsWith("/protected/lock")
      ? reply(null, 204)
      : reply({ ...identity, unlocked: true, unlocked_until: "2026-10-16T00:15:00Z" }),
  );
  await assert.rejects(api.useDeviceSession("saved-token"), { code: "protected_lock_failed" });
  assert.equal(api.identity, null);
});

test("first-account creation establishes a session and serializes authentication", async () => {
  let finish!: (value: unknown) => void;
  const response = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const requests: Array<{ url: string; options: FetchOptions }> = [];
  const api = new Api("https://media.example", "stale-token", async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: async () => response };
  });
  api.identity = identity;
  const pending = api.createFirstAccount("owner", "chosen-setup-password");
  assert.equal(api.identity, null);
  await assert.rejects(api.createFirstAccount("other", "other-password"), {
    code: "sign_in_pending",
  });
  await assert.rejects(api.signIn("owner", "chosen-setup-password"), { code: "sign_in_pending" });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.url, "https://media.example/api/v1/setup");
  assert.equal(requests[0]!.options.credentials, "include");
  assert.equal(requests[0]!.options.headers!.Authorization, undefined);
  assert.equal(requests[0]!.options.headers!["X-CSRF-Token"], undefined);
  finish({ ...identity, admin: true });
  assert.equal((await pending).admin, true);
  assert.deepEqual(api.identity, { ...identity, admin: true });
});

test("a late setup response cannot restore a retired session", async () => {
  let finish!: (value: unknown) => void;
  const response = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const api = new Api("https://media.example", null, async () => ({
    ok: true,
    status: 200,
    json: async () => response,
  }));
  const pending = api.createFirstAccount("owner", "chosen-setup-password");
  api.forgetSession();
  finish(identity);
  await assert.rejects(pending, { code: "session_changed" });
  assert.equal(api.identity, null);
});

test("an expired authenticated session clears credentials and notifies once", async () => {
  let events = 0;
  const requests: FetchOptions[] = [];
  const api = new Api("https://media.example", "original-token", async (_, options) => {
    requests.push(options);
    return reply({ error: "sign_in_required" }, 401);
  });
  api.identity = identity;
  api.subscribeSessionInvalidation(() => events++);
  await assert.rejects(api.request("/api/v1/items"), { code: "sign_in_required", status: 401 });
  assert.equal(api.identity, null);
  assert.equal(events, 1);
  await assert.rejects(api.request("/api/v1/items"), { status: 401 });
  assert.equal(events, 1);
  assert.equal(requests[0]!.headers!.Authorization, "Bearer original-token");
  assert.equal(requests[1]!.headers!.Authorization, undefined);
  assert.equal(requests[1]!.headers!["X-CSRF-Token"], undefined);
});

test("failed password verification and forbidden requests keep the session", async () => {
  for (const [status, code] of [
    [401, "invalid_credentials"],
    [403, "sign_in_required"],
    [503, "sign_in_required"],
  ] as const) {
    const api = new Api("https://media.example", "original-token", async () =>
      reply({ error: code }, status),
    );
    api.identity = identity;
    let events = 0;
    api.subscribeSessionInvalidation(() => events++);
    await assert.rejects(api.request("/api/v1/protected/pin", "PUT", { password: "wrong" }), {
      code,
      status,
    });
    assert.equal(api.identity, identity);
    assert.equal(events, 0);
  }
});

test("anonymous sign-in errors do not publish a session expiry", async () => {
  const api = new Api("https://media.example", null, async () =>
    reply({ error: "sign_in_required" }, 401),
  );
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  await assert.rejects(api.restore(), { status: 401 });
  assert.equal(events, 0);
});

test("nested feature clients report expiry to their active owner", async () => {
  const api = new Api("https://media.example", "original-token", async () =>
    reply({ error: "sign_in_required" }, 401),
  );
  api.identity = identity;
  const first = api.sessionClient().sessionClient();
  const second = api.sessionClient();
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  await assert.rejects(first.request("/api/v1/items"), { status: 401 });
  assert.equal(api.identity, null);
  await assert.rejects(second.request("/api/v1/items"), { status: 401 });
  assert.equal(events, 1);
});

test("an old feature client cannot expire a replacement connection", async () => {
  const requests: FetchOptions[] = [];
  const api = new Api("https://media.example", "original-token", async (url, options) => {
    requests.push(options);
    return url.endsWith("/auth/me") ? reply(identity) : reply({ error: "sign_in_required" }, 401);
  });
  api.identity = identity;
  const old = api.sessionClient().sessionClient();
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  await api.useDeviceSession("replacement-token");
  await assert.rejects(old.request("/api/v1/items"), { status: 401 });
  assert.equal(api.identity?.session_id, identity.session_id);
  assert.equal(events, 0);
  await api.restore();
  assert.equal(requests.at(-1)!.headers!.Authorization, "Bearer replacement-token");
});

test("a late expiry body cannot invalidate the new session", async () => {
  let finish!: (value: unknown) => void;
  let decoding!: () => void;
  const started = new Promise<void>((resolve) => {
    decoding = resolve;
  });
  const body = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const transport: Transport = async (url) =>
    url.endsWith("/auth/me")
      ? reply(identity)
      : {
          ok: false,
          status: 401,
          json: () => {
            decoding();
            return body;
          },
        };
  const api = new Api("https://media.example", "original-token", transport);
  api.identity = identity;
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  const pending = api.request("/api/v1/items");
  await started;
  await api.useDeviceSession("replacement-token");
  finish({ error: "sign_in_required" });
  await assert.rejects(pending, { code: "session_changed" });
  assert.equal(api.identity?.session_id, identity.session_id);
  assert.equal(events, 0);
});

test("removing an expiry subscriber leaves session invalidation active", async () => {
  const api = new Api("https://media.example", "original-token", async () =>
    reply({ error: "sign_in_required" }, 401),
  );
  api.identity = identity;
  let events = 0;
  const remove = api.subscribeSessionInvalidation(() => events++);
  remove();
  await assert.rejects(api.request("/api/v1/items"), { status: 401 });
  assert.equal(api.identity, null);
  assert.equal(events, 0);
});

test("session verification rejects replaced cookies and server profile conflicts", async () => {
  for (const response of [
    reply({ ...identity, session_id: "00000000-0000-4000-8000-000000000004" }),
    reply({ ...identity, profile_id: "00000000-0000-4000-8000-000000000005" }),
    reply({ error: "session_changed" }, 409),
  ]) {
    const api = new Api("https://media.example", null, async () => response);
    api.identity = identity;
    let events = 0;
    api.subscribeSessionInvalidation(() => events++);
    await assert.rejects(api.verifySession(), { code: "session_changed", status: 409 });
    assert.equal(api.identity, null);
    assert.equal(events, 1);
  }
});

test("session verification preserves the existing protected deadline", async (context) => {
  let elapsed = 0;
  context.mock.method(performance, "now", () => elapsed);
  const unlocked = { ...identity, unlocked: true, unlocked_until: "2026-10-16T00:00:05Z" };
  const api = new Api("https://media.example", null, async () => reply(unlocked));
  await api.restore();
  const original = api.identity;
  elapsed = 3000;
  await api.verifySession();
  assert.equal(api.identity, original);
  assert.equal(api.unlockRemainingMillis(), 2000);
});

test("session verification waits for an explicit profile change to finish", async () => {
  let finish!: (value: Awaited<ReturnType<Transport>>) => void;
  const response = new Promise<Awaited<ReturnType<Transport>>>((resolve) => {
    finish = resolve;
  });
  const paths: string[] = [];
  const api = new Api("https://media.example", null, async (url) => {
    paths.push(url);
    return response;
  });
  api.identity = identity;
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  const changed = { ...identity, profile_id: "00000000-0000-4000-8000-000000000005" };
  const pending = api.activateProfile(changed.profile_id);
  await api.verifySession();
  assert.equal(paths.length, 1);
  finish(reply(changed));
  await pending;
  assert.equal(api.identity?.profile_id, changed.profile_id);
  assert.equal(events, 0);
});

test("an old verification cannot invalidate a newly activated profile", async () => {
  let finish!: (value: Awaited<ReturnType<Transport>>) => void;
  const response = new Promise<Awaited<ReturnType<Transport>>>((resolve) => {
    finish = resolve;
  });
  const changed = { ...identity, profile_id: "00000000-0000-4000-8000-000000000005" };
  const api = new Api("https://media.example", null, async (url) =>
    url.endsWith("/auth/me") ? response : reply(changed),
  );
  api.identity = identity;
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  const pending = api.verifySession();
  await api.activateProfile(changed.profile_id);
  finish(reply({ error: "session_changed" }, 409));
  await assert.rejects(pending, { code: "session_changed" });
  assert.equal(api.identity?.profile_id, changed.profile_id);
  assert.equal(events, 0);
});

test("changed account capabilities require a fresh connection", async () => {
  for (const change of [{ admin: true }, { adult: false }]) {
    const api = new Api("https://media.example", null, async () =>
      reply({ ...identity, ...change }),
    );
    api.identity = identity;
    const reasons: string[] = [];
    api.subscribeSessionInvalidation((reason) => reasons.push(reason));
    await assert.rejects(api.verifySession(), { code: "session_changed" });
    assert.equal(api.identity, null);
    assert.deepEqual(reasons, ["changed"]);
  }
});

test("a server-side relock invalidates an already unlocked client", async () => {
  const unlocked = { ...identity, unlocked: true, unlocked_until: "2026-10-16T00:05:00Z" };
  const api = new Api("https://media.example", null, async () => reply(identity));
  api.identity = unlocked;
  const reasons: string[] = [];
  api.subscribeSessionInvalidation((reason) => reasons.push(reason));
  await assert.rejects(api.verifySession(), { code: "session_changed" });
  assert.equal(api.unlockRemainingMillis(), 0);
  assert.equal(api.identity, null);
  assert.deepEqual(reasons, ["changed"]);
});

test("an explicit local lock cannot be mistaken for an external session change", async () => {
  let finish!: (value: Awaited<ReturnType<Transport>>) => void;
  const response = new Promise<Awaited<ReturnType<Transport>>>((resolve) => {
    finish = resolve;
  });
  const api = new Api("https://media.example", null, async (url) =>
    url.endsWith("/auth/me") ? response : reply(null, 204),
  );
  api.identity = { ...identity, unlocked: true, unlocked_until: "2026-10-16T00:05:00Z" };
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  const pending = api.verifySession();
  await api.lockProtected();
  assert.equal(api.identity?.unlocked, false);
  assert.equal(api.unlockRemainingMillis(), 0);
  finish(reply(identity));
  await pending;
  assert.equal(events, 0);
});

test("verification does not reveal a protected scope unlocked elsewhere", async () => {
  const api = new Api("https://media.example", null, async () =>
    reply({ ...identity, unlocked: true }),
  );
  api.identity = identity;
  await api.verifySession();
  assert.equal(api.identity, identity);
  assert.equal(api.identity.unlocked, false);
  assert.equal(api.unlockRemainingMillis(), 0);
});

test("authenticated requests bind the permission snapshot and anonymous restore omits it", async () => {
  const requests: FetchOptions[] = [];
  const api = new Api("https://media.example", "original-token", async (_, options) => {
    requests.push(options);
    return reply(identity);
  });
  await api.restore();
  assert.equal(requests[0]!.headers!["X-Foxytail-Permissions"], undefined);
  await api.sessionClient().request("/api/v1/items");
  assert.equal(requests[1]!.headers!["X-Foxytail-Permissions"], identity.permissions_version);
  api.forgetSession();
  await api.restore();
  assert.equal(requests[2]!.headers!["X-Foxytail-Permissions"], undefined);
});

test("permission conflicts in nested feature clients clear their active owner once", async () => {
  const api = new Api("https://media.example", "original-token", async () =>
    reply({ error: "session_changed" }, 409),
  );
  api.identity = identity;
  const first = api.sessionClient().sessionClient();
  const second = api.sessionClient();
  const events: string[] = [];
  api.subscribeSessionInvalidation((reason) => events.push(reason));
  await assert.rejects(first.request("/api/v1/items"), { code: "session_changed", status: 409 });
  assert.equal(api.identity, null);
  await assert.rejects(second.request("/api/v1/items"), { status: 409 });
  assert.deepEqual(events, ["changed"]);
});

test("ordinary conflicts and malformed permission scopes preserve the active session", async () => {
  for (const [status, code] of [
    [409, "revision_conflict"],
    [400, "invalid_permission_scope"],
    [403, "session_changed"],
  ] as const) {
    const api = new Api("https://media.example", "original-token", async () =>
      reply({ error: code }, status),
    );
    api.identity = identity;
    let events = 0;
    api.subscribeSessionInvalidation(() => events++);
    await assert.rejects(api.request("/api/v1/items"), { code, status });
    assert.equal(api.identity, identity);
    assert.equal(events, 0);
  }
});

test("session verification detects a changed permission version without a role change", async () => {
  const api = new Api("https://media.example", "original-token", async () =>
    reply({ ...identity, permissions_version: "00000000-0000-4000-8000-000000000005" }),
  );
  api.identity = identity;
  const events: string[] = [];
  api.subscribeSessionInvalidation((reason) => events.push(reason));
  await assert.rejects(api.verifySession(), { code: "session_changed", status: 409 });
  assert.equal(api.identity, null);
  assert.deepEqual(events, ["changed"]);
});

test("a late permission conflict cannot clear a replacement device session", async () => {
  let finish!: (value: unknown) => void;
  let decoding!: () => void;
  const started = new Promise<void>((resolve) => {
    decoding = resolve;
  });
  const body = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const api = new Api("https://media.example", "original-token", async (url) =>
    url.endsWith("/auth/me")
      ? reply(identity)
      : {
          ok: false,
          status: 409,
          json: async () => {
            decoding();
            return body;
          },
        },
  );
  api.identity = identity;
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  const pending = api.request("/api/v1/items");
  await started;
  await api.useDeviceSession("replacement-token");
  finish({ error: "session_changed" });
  await assert.rejects(pending, { code: "session_changed", status: 409 });
  assert.equal(api.identity?.permissions_version, identity.permissions_version);
  assert.equal(events, 0);
});

test("an old feature permission conflict cannot invalidate its replacement connection", async () => {
  const api = new Api("https://media.example", "original-token", async (url) =>
    url.endsWith("/auth/me") ? reply(identity) : reply({ error: "session_changed" }, 409),
  );
  api.identity = identity;
  const old = api.sessionClient().sessionClient();
  let events = 0;
  api.subscribeSessionInvalidation(() => events++);
  await api.useDeviceSession("replacement-token");
  await assert.rejects(old.request("/api/v1/items"), { status: 409 });
  assert.equal(api.identity?.permissions_version, identity.permissions_version);
  assert.equal(events, 0);
});

test("sign-in retires the previous scope and refuses overlapping authentication", async () => {
  let finish!: (value: unknown) => void;
  const body = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const requests: FetchOptions[] = [];
  const api = new Api("https://media.example", "previous-token", async (url, options) => {
    requests.push(options);
    return url.endsWith("/auth/login")
      ? { ok: true, status: 200, json: async () => body }
      : reply({ error: "sign_in_required" }, 401);
  });
  api.identity = identity;
  const previous = api.sessionClient();
  const pending = api.signIn("fixture", "password");
  assert.equal(api.identity, null);
  await assert.rejects(api.signIn("another", "password"), { code: "sign_in_pending", status: 409 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0]!.headers!.Authorization, undefined);
  assert.equal(requests[0]!.headers!["X-Foxytail-Profile"], undefined);
  finish(identity);
  assert.equal(await pending, identity);
  await assert.rejects(previous.request("/api/v1/items"), { status: 401 });
  assert.equal(api.identity, identity);
});

test("failed sign-in releases its pending state for an explicit retry", async () => {
  let calls = 0;
  const api = new Api("https://media.example", null, async () =>
    ++calls === 1 ? reply({ error: "invalid_credentials" }, 401) : reply(identity),
  );
  await assert.rejects(api.signIn("fixture", "wrong"), {
    code: "invalid_credentials",
    status: 401,
  });
  assert.equal(await api.signIn("fixture", "correct"), identity);
  assert.equal(calls, 2);
});

test("retiring a pending sign-in keeps authentication serialized until the response settles", async () => {
  let finish!: (value: unknown) => void;
  let decoding!: () => void;
  const started = new Promise<void>((resolve) => {
    decoding = resolve;
  });
  const body = new Promise<unknown>((resolve) => {
    finish = resolve;
  });
  const replacement = { ...identity, session_id: "00000000-0000-4000-8000-000000000006" };
  const api = new Api("https://media.example", null, async (url) =>
    url.endsWith("/auth/login")
      ? {
          ok: true,
          status: 200,
          json: async () => {
            decoding();
            return body;
          },
        }
      : reply(replacement),
  );
  const pending = api.signIn("fixture", "password");
  await started;
  await api.useDeviceSession("replacement-token");
  await assert.rejects(api.signIn("another", "password"), { code: "sign_in_pending", status: 409 });
  finish(identity);
  await assert.rejects(pending, { code: "session_changed", status: 409 });
  assert.equal(api.identity, replacement);
});

for (const operation of ["signIn", "restore", "activateProfile"] as const) {
  test(`${operation} rejects an identity retired between request completion and adoption`, async () => {
    const api = new Api("https://media.example", null, async () => ({
      ok: true,
      status: 200,
      json: async () => {
        queueMicrotask(() => queueMicrotask(() => api.forgetSession()));
        return identity;
      },
    }));
    api.identity = identity;
    const pending =
      operation === "signIn"
        ? api.signIn("fixture", "password")
        : operation === "restore"
          ? api.restore()
          : api.activateProfile(identity.profile_id);
    await assert.rejects(pending, { code: "session_changed", status: 409 });
    assert.equal(api.identity, null);
  });
}
