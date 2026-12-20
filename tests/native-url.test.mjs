import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";
import {
  Api,
  validateOrigin,
  serverConnectionFromQr,
  search_library,
} from "../packages/sdk/src/index.ts";

const reactNativeStub = "data:text/javascript,export const NativeModules = {};";
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return specifier === "react-native"
      ? { url: reactNativeStub, shortCircuit: true }
      : nextResolve(specifier, context);
  },
});
const { URL, URLSearchParams } =
  await import("../apps/android/node_modules/react-native-url-polyfill/js/URL.js");
hooks.deregister();

test("Android URL parsing preserves scope and normalizes server identities", async (context) => {
  context.mock.property(globalThis, "URL", URL);
  context.mock.property(globalThis, "URLSearchParams", URLSearchParams);
  assert.equal(validateOrigin("https://MEDIA.example:443/"), "https://media.example");
  assert.equal(validateOrigin("https://[2001:db8::1]:8443/"), "https://[2001:db8::1]:8443");
  const serverId = "00000000-0000-4000-8000-000000000001";
  const code = "a".repeat(64);
  assert.deepEqual(
    serverConnectionFromQr(`https://MEDIA.example/pair#server_id=${serverId}&invitation=${code}`),
    { origin: "https://media.example", invitation: { serverId, code } },
  );
  for (const origin of [
    "https://user:password@media.example",
    "https://media.example/library",
    "https://media.example?token=secret",
    "http://media.example",
    "https://media.example:99999",
  ])
    assert.throws(() => validateOrigin(origin));
  const requests = [];
  const api = new Api("https://media.example", "synthetic-token", async (url) => {
    requests.push(url);
    return { ok: true, status: 200, json: async () => ({ items: [] }) };
  });
  for (const path of [
    "/api/v1/../../outside",
    "/api/v1/%2e%2e/outside",
    "/api/v1/.%2E/outside",
    "//other.example/api/v1/items",
    "/api/v1/items#fragment",
  ])
    await assert.rejects(api.request(path), /Invalid API path/);
  assert.equal(requests.length, 0);
  await search_library(api, { query: "Björk & 東京", limit: 20 });
  const request = new URL(requests[0]);
  assert.equal(request.origin, "https://media.example");
  assert.equal(request.searchParams.get("query"), "Björk & 東京");
  assert.equal(request.searchParams.get("limit"), "20");
});
