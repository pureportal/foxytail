import { integrationUrl } from "../packages/features/src/integration-address.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { IntegrationCheck } from "../packages/features/src/integration-check.ts";

const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});
const ready = {
  status: "completed",
  result: {
    type: "diagnostic",
    diagnostic: { provider: "tmdb" },
  },
};

test("integration checks follow queued work and return only their provider's result", async () => {
  for (const provider of ["tmdb", "newznab"]) {
    let polls = 0;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/test")) {
        assert.equal(url, "/api/v1/integrations/provider/test");
        assert.equal(options.method, "POST");
        return reply({ id: "check" }, 202);
      }
      assert.equal(url, "/api/v1/jobs/check");
      return reply(++polls < 2 ? { status: "working" } : ready);
    });
    const check = new IntegrationCheck(api, "provider", provider, async () => {});
    if (provider === "tmdb") assert.deepEqual(await check.test(), ready.result.diagnostic);
    else await assert.rejects(check.test(), { code: "invalid_provider_response" });
    assert.deepEqual(check.getSnapshot(), { running: false, cancelling: false });
  }
});

test("cancelled and disposed integration checks never publish late results", async () => {
  for (const action of ["cancel", "dispose"]) {
    let finish!: (value: ReturnType<typeof reply>) => void;
    let cancelled = false;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/test")) return reply({ id: "check" }, 202);
      if (options.method === "DELETE") {
        cancelled = true;
        return reply(null, 204);
      }
      return new Promise<ReturnType<typeof reply>>((resolve) => {
        finish = resolve;
      });
    });
    const check = new IntegrationCheck(api, "provider", "tmdb");
    const pending = check.test();
    while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
    if (action === "cancel") assert.equal(await check.cancel(), null);
    else check.clear();
    finish(reply(ready));
    assert.equal(await pending, null);
    assert.equal(cancelled, action === "cancel");
    assert.deepEqual(check.getSnapshot(), { running: false, cancelling: false });
  }
});

test("a failed check releases its controls and can be retried", async () => {
  let failed = true;
  const api = new Api("", null, async (url) =>
    reply(
      url.endsWith("/test")
        ? { id: "check" }
        : failed
          ? { status: "failed", error: { code: "unavailable", reason: "integration_unavailable" } }
          : ready,
    ),
  );
  const check = new IntegrationCheck(api, "provider", "tmdb");
  await assert.rejects(check.test(), { code: "integration_unavailable" });
  assert.equal(check.getSnapshot().running, false);
  failed = false;
  assert.deepEqual(await check.test(), ready.result.diagnostic);
});

test("integration addresses accept a host without a scheme", () => {
  assert.equal(integrationUrl(" indexer.example "), "https://indexer.example");
  assert.equal(integrationUrl("https://indexer.example/api"), "https://indexer.example/api");
  assert.equal(integrationUrl("HTTP://10.0.0.2:8080"), "HTTP://10.0.0.2:8080");
});
