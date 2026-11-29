import assert from "node:assert/strict";
import test from "node:test";
import type { Identity } from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";

const identity: Identity = {
  account_id: "00000000-0000-4000-8000-000000000001",
  profile_id: "00000000-0000-4000-8000-000000000002",
  session_id: "00000000-0000-4000-8000-000000000003",
  username: "fixture",
  profile_name: "Fixture",
  admin: false,
  adult: true,
  child: false,
  pin: false,
  settings_approved: false,
  settings_until: null,
  device_settings: "open",
  shared: false,
  age_limit: null,
  party: [],
  unlock_minutes: 15,
  unlocked: false,
  unlocked_until: null,
  permissions_version: "00000000-0000-4000-8000-000000000004",
  server_time: "2026-11-26T00:00:00Z",
  csrf: "fixture-csrf",
};
const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});

test("concurrent expired browser requests wait for one refresh and retry", async () => {
  let access = "old";
  const paths: string[] = [];
  let finish!: () => void;
  const refreshed = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const api = new Api("https://media.example", null, async (url, options) => {
    const path = new URL(url).pathname;
    paths.push(path);
    assert.equal(options.credentials, "include");
    assert.equal(options.headers?.Authorization, undefined);
    if (path === "/api/v1/auth/refresh") {
      await refreshed;
      access = "new";
      return reply(null, 204);
    }
    if (access === "old") return reply({ error: "access_token_expired" }, 401);
    return reply(path === "/api/v1/auth/me" ? identity : { path });
  });
  const requests = [
    api.request("/api/v1/auth/me"),
    api.request("/api/v1/home"),
    api.request("/api/v1/movies"),
  ];
  await new Promise((resolve) => setTimeout(resolve, 0));
  finish();
  const [me, home, movies] = await Promise.all(requests);
  assert.deepEqual(me, identity);
  assert.deepEqual(home, { path: "/api/v1/home" });
  assert.deepEqual(movies, { path: "/api/v1/movies" });
  assert.equal(paths.filter((path) => path === "/api/v1/auth/refresh").length, 1);
});

test("a request answered after another refresh retries without rotating again", async () => {
  let access = "old";
  let refreshes = 0;
  let releaseLate!: () => void;
  const late = new Promise<void>((resolve) => {
    releaseLate = resolve;
  });
  const api = new Api("https://media.example", null, async (url) => {
    const path = new URL(url).pathname;
    if (path === "/api/v1/auth/refresh") {
      refreshes++;
      access = "new";
      return reply(null, 204);
    }
    if (path === "/api/v1/late" && access === "old") {
      await late;
      return reply({ error: "access_token_expired" }, 401);
    }
    if (access === "old") return reply({ error: "sign_in_required" }, 401);
    return reply({ path });
  });
  const slow = api.request("/api/v1/late");
  assert.deepEqual(await api.request("/api/v1/home"), { path: "/api/v1/home" });
  releaseLate();
  assert.deepEqual(await slow, { path: "/api/v1/late" });
  assert.equal(refreshes, 1);
});

test("a rejected browser refresh signs out once", async () => {
  let expired = false;
  const reasons: string[] = [];
  const api = new Api("https://media.example", null, async (url) => {
    const path = new URL(url).pathname;
    if (path === "/api/v1/auth/refresh") return reply({ error: "refresh_credential_reused" }, 401);
    if (expired) return reply({ error: "access_token_expired" }, 401);
    return reply(identity);
  });
  api.subscribeSessionInvalidation((reason) => reasons.push(reason));
  await api.restore();
  expired = true;
  await assert.rejects(api.request("/api/v1/home"), { code: "refresh_credential_reused" });
  assert.equal(api.identity, null);
  assert.deepEqual(reasons, ["expired"]);
});

test("an unavailable refresh keeps the browser session", async () => {
  let expired = false;
  const reasons: string[] = [];
  const api = new Api("https://media.example", null, async (url) => {
    const path = new URL(url).pathname;
    if (path === "/api/v1/auth/refresh") return reply({ error: "try_again_later" }, 429);
    if (expired) return reply({ error: "access_token_expired" }, 401);
    return reply(identity);
  });
  api.subscribeSessionInvalidation((reason) => reasons.push(reason));
  await api.restore();
  expired = true;
  await assert.rejects(api.request("/api/v1/home"), { code: "try_again_later", status: 429 });
  assert.deepEqual(api.identity, identity);
  assert.deepEqual(reasons, []);
});

test("other authentication failures do not refresh", async () => {
  const paths: string[] = [];
  const api = new Api("https://media.example", null, async (url) => {
    const path = new URL(url).pathname;
    paths.push(path);
    return reply({ error: "invalid_credentials" }, 401);
  });
  await assert.rejects(api.signIn("fixture", "wrong"), { code: "invalid_credentials" });
  assert.deepEqual(paths, ["/api/v1/auth/login"]);
});
