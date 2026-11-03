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
  state: "ready",
  result: {
    type: "diagnostic",
    diagnostic: { provider: "sabnzbd", version: "5.1.3", categories: ["movies"] },
  },
};

test("integration checks follow queued work and return only their provider's result", async () => {
  for (const provider of ["sabnzbd", "newznab"]) {
    let polls = 0;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/test")) {
        assert.equal(url, "/api/v1/integrations/downloader/test");
        assert.equal(options.method, "POST");
        return reply({ id: "check" }, 202);
      }
      assert.equal(url, "/api/v1/provider-operations/check");
      return reply(++polls < 2 ? { state: "queued" } : ready);
    });
    const check = new IntegrationCheck(api, "downloader", provider, async () => {});
    if (provider === "sabnzbd") assert.deepEqual(await check.test(), ready.result.diagnostic);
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
    const check = new IntegrationCheck(api, "downloader", "sabnzbd");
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
          ? { state: "failed", error_code: "integration_unavailable" }
          : ready,
    ),
  );
  const check = new IntegrationCheck(api, "downloader", "sabnzbd");
  await assert.rejects(check.test(), { code: "integration_unavailable" });
  assert.equal(check.getSnapshot().running, false);
  failed = false;
  assert.deepEqual(await check.test(), ready.result.diagnostic);
});
