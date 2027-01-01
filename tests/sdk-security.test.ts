import assert from "node:assert/strict";
import test from "node:test";
import {
  Api,
  ApiError,
  checkServer,
  validateOrigin,
  type FetchOptions,
  type Transport,
} from "../packages/sdk/src/index.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((complete, fail) => {
    resolve = complete;
    reject = fail;
  });
  return { promise, resolve, reject };
}

test("errors from the AI settings keep their code", async () => {
  const api = new Api("https://media.example", "synthetic-token", async () => ({
    ok: false,
    status: 400,
    json: async () => ({ error: "invalid_token" }),
  }));
  await assert.rejects(
    api.request("/api/v1/ai/settings/providers/claude/token", "PUT", { token: "wrong" }),
    (error: unknown) => error instanceof ApiError && error.code === "invalid_token",
  );
});

test("changing identity rejects an earlier response", async () => {
  let complete!: (value: { ok: boolean; status: number; json(): Promise<unknown> }) => void;
  const transport: Transport = () =>
    new Promise((resolve) => {
      complete = resolve;
    });
  const api = new Api("https://media.example", "synthetic-token", transport);
  const pending = api.request("/api/v1/items");
  api.forgetSession();
  complete({
    ok: true,
    status: 200,
    json: async () => ({ items: [{ title: "Restricted test fixture" }] }),
  });
  await assert.rejects(
    pending,
    (error: unknown) => error instanceof ApiError && error.code === "session_changed",
  );
});

test("a late error body cannot return the previous session's error", async () => {
  for (const status of [401, 403, 409, 503]) {
    const body = deferred<unknown>();
    const decoding = deferred<void>();
    const api = new Api("https://media.example", "synthetic-token", async () => ({
      ok: false,
      status,
      json: () => {
        decoding.resolve();
        return body.promise;
      },
    }));
    const pending = api.request("/api/v1/items");
    await decoding.promise;
    api.forgetSession();
    body.resolve({ code: "previous_session_error" });
    await assert.rejects(pending, { code: "session_changed", status: 409 });
  }
});

test("transport failures stay scoped to the initiating session", async () => {
  for (const changed of [false, true]) {
    const response = deferred<Awaited<ReturnType<Transport>>>();
    const failure = new Error("Connection unavailable");
    const api = new Api("https://media.example", "synthetic-token", () => response.promise);
    const pending = api.request("/api/v1/items");
    if (changed) api.forgetSession();
    response.reject(failure);
    await assert.rejects(pending, (error) =>
      changed
        ? error instanceof ApiError && error.code === "session_changed" && error.status === 409
        : error === failure,
    );
  }
});

test("body decoding failures cannot escape a retired session", async () => {
  for (const ok of [false, true])
    for (const changed of [false, true]) {
      const body = deferred<unknown>();
      const decoding = deferred<void>();
      const failure = new SyntaxError("Invalid response body");
      const api = new Api("https://media.example", "synthetic-token", async () => ({
        ok,
        status: ok ? 200 : 401,
        json: () => {
          decoding.resolve();
          return body.promise;
        },
      }));
      const pending = api.request("/api/v1/items");
      await decoding.promise;
      if (changed) api.forgetSession();
      body.reject(failure);
      await assert.rejects(pending, (error) => {
        if (changed)
          return (
            error instanceof ApiError && error.code === "session_changed" && error.status === 409
          );
        if (ok) return error === failure;
        return error instanceof ApiError && error.code === "request_failed" && error.status === 401;
      });
    }
});

test("current error responses retain their status and server error code", async () => {
  const api = new Api("https://media.example", "synthetic-token", async () => ({
    ok: false,
    status: 403,
    json: async () => ({ code: "permission_denied" }),
  }));
  await assert.rejects(api.request("/api/v1/items"), { code: "permission_denied", status: 403 });
});

test("protected expiry uses server time and does not restart after a clock change", async (context) => {
  let elapsed = 100;
  context.mock.method(performance, "now", () => elapsed);
  const api = new Api("https://media.example", "synthetic-token", async () => {
    elapsed += 50;
    return {
      ok: true,
      status: 200,
      json: async () => ({
        unlocked: true,
        permissionsVersion: "00000000-0000-4000-8000-000000000004",
        serverTime: "2060-01-01T00:00:00Z",
        unlockedUntil: "2060-01-01T00:00:05Z",
      }),
    };
  });
  await api.restore();
  assert.equal(api.unlockRemainingMillis(), 4950);
  context.mock.method(Date, "now", () => 0);
  elapsed += 4000;
  assert.equal(api.unlockRemainingMillis(), 950);
  elapsed += 1000;
  assert.equal(api.unlockRemainingMillis(), 0);
  api.forgetSession();
  assert.equal(api.unlockRemainingMillis(), 0);
});

const deviceIdentity = async () => ({ sessionId: "device", unlocked: false });

test("device sign-out revokes its token for the client with unload delivery", async () => {
  const requests: Array<{ url: string; options: FetchOptions }> = [];
  const api = new Api("https://media.example", null, async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 200, json: deviceIdentity };
  });
  await api.useDeviceSession("test-token", "foxytail-tv");
  await api.signOut();
  const revoke = requests.at(-1)!;
  assert.equal(revoke.url, "https://media.example/oauth/revoke");
  assert.equal(revoke.options.body, "token=test-token&client_id=foxytail-tv");
  assert.equal(revoke.options.keepalive, true);
  assert.equal(revoke.options.redirect, "error");
  assert.equal(revoke.options.credentials, "omit");
  assert.equal(api.identity, null);
});

test("browser sign-out ends the account cookie session", async () => {
  const requests: Array<{ url: string; options: FetchOptions }> = [];
  const api = new Api("https://media.example", null, async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 204, json: async () => null };
  });
  await api.signOut();
  assert.equal(requests[0]!.url, "https://media.example/auth/sign-out");
  assert.equal(requests[0]!.options.credentials, "include");
  assert.equal(requests[0]!.options.headers!["Content-Type"], "application/json");
});

test("sign-out clears local credentials when the server cannot be reached", async () => {
  const requests: FetchOptions[] = [];
  const api = new Api("https://media.example", null, async (url, options) => {
    requests.push(options);
    if (url.endsWith("/oauth/revoke")) throw new Error("Connection unavailable");
    return { ok: true, status: 200, json: deviceIdentity };
  });
  await api.useDeviceSession("synthetic-token", "foxytail-tv");
  await assert.rejects(api.signOut());
  await api.request("/api/v1/items");
  assert.equal(requests[0]!.headers!.Authorization, "Bearer synthetic-token");
  assert.equal(requests.at(-1)!.headers!.Authorization, undefined);
  assert.equal(api.identity, null);
});

test("a delayed sign-out cannot clear a replacement device session", async () => {
  const revoke = deferred<Awaited<ReturnType<Transport>>>();
  const requests: FetchOptions[] = [];
  const api = new Api("https://media.example", null, async (url, options) => {
    requests.push(options);
    if (url.endsWith("/oauth/revoke")) return revoke.promise;
    return { ok: true, status: 200, json: async () => ({ sessionId: "replacement" }) };
  });
  await api.useDeviceSession("original-token", "foxytail-tv");
  const pending = api.signOut();
  await api.useDeviceSession("replacement-token", "foxytail-tv");
  revoke.resolve({ ok: true, status: 200, json: async () => null });
  await pending;
  assert.equal(api.identity?.sessionId, "replacement");
  await api.request("/api/v1/items");
  assert.equal(requests.at(-1)!.headers!.Authorization, "Bearer replacement-token");
});

test("playback cleanup stays bound to the original server session", async () => {
  const requests: Array<{ url: string; options: FetchOptions }> = [];
  const api = new Api("https://one.example", "synthetic-token", async (url, options) => {
    requests.push({ url, options });
    return { ok: true, status: 204, json: async () => undefined };
  });
  const playback = api.sessionClient();
  api.forgetSession();
  await playback.request("/api/v1/playback-sessions/one", "DELETE");
  assert.equal(requests[0]!.url, "https://one.example/api/v1/playback-sessions/one");
  assert.equal(requests[0]!.options.headers!.Authorization, "Bearer synthetic-token");
  await api.request("/api/v1/items");
  assert.equal(requests[1]!.options.headers!.Authorization, undefined);
});

test("API paths cannot redirect the scoped transport", async () => {
  let called = false;
  const api = new Api("https://media.example", null, async () => {
    called = true;
    throw new Error("Unexpected request");
  });
  for (const path of [
    "//other.example/api/v1/items",
    "/\\other.example/api/v1/items",
    "/api/v1/items#fragment",
    "/api/v1/items\n",
    "/api/v1/../../outside",
    "/api/v1/%2e%2e/outside",
    "https://other.example/api/v1/items",
    "/unapproved",
  ]) {
    await assert.rejects(api.request(path), /Invalid API path/);
  }
  assert.equal(called, false);
});

test("server origins and discovery identities are validated before enrollment", async () => {
  for (const origin of [
    "http://media.example",
    "https://user:password@media.example",
    "https://media.example/path",
    "https://media.example?key=value",
    "https://media.example#fragment",
  ])
    assert.throws(() => validateOrigin(origin));
  assert.equal(validateOrigin("https://MEDIA.example/"), "https://media.example");
  assert.equal(validateOrigin("http://127.0.0.1:18096", true), "http://127.0.0.1:18096");
  const transport: Transport = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ server_id: "untrusted", api_version: "1" }),
  });
  await assert.rejects(checkServer("https://media.example", transport), /Invalid server response/);
  await assert.rejects(checkServer("http://127.0.0.1:18096", transport), /HTTPS/);
});
