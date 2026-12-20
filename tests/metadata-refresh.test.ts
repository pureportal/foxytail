import assert from "node:assert/strict";
import { test } from "node:test";
import { Api, ApiError } from "../packages/sdk/src/index.ts";
import { MetadataRefresh } from "../packages/features/src/metadata-refresh.ts";

const input = {
  integrationId: "provider",
  reference: { entity: "movie", id: "42", locale: "en" },
};
const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});
const ready = { status: "completed", result: { type: "metadata_refreshed", itemId: "film" } };

test("metadata refresh follows queued work and applies only a confirmed item result", async () => {
  let polls = 0;
  const api = new Api("", null, async (url, options) => {
    if (url.endsWith("/refresh-metadata")) {
      assert.equal(options.method, "POST");
      assert.deepEqual(JSON.parse(options.body as string), input);
      return reply({ id: "operation" }, 202);
    }
    polls++;
    return reply(polls < 3 ? { status: "working" } : ready);
  });
  const model = new MetadataRefresh(api, "film", async () => {});
  const pending = model.refresh(input);
  assert.equal(model.getSnapshot().running, true);
  assert.equal(await pending, true);
  assert.equal(polls, 3);
  assert.deepEqual(model.getSnapshot(), { running: false, cancelling: false });
});

test("cleared metadata scopes discard delayed starts and results", async () => {
  let start!: (value: ReturnType<typeof reply>) => void;
  let finish!: (value: ReturnType<typeof reply>) => void;
  let calls = 0;
  const api = new Api("", null, async (url) => {
    calls++;
    return new Promise<ReturnType<typeof reply>>((resolve) => {
      if (url.endsWith("/refresh-metadata")) start = resolve;
      else finish = resolve;
    });
  });
  const model = new MetadataRefresh(api, "film");
  const lateStart = model.refresh(input);
  model.clear();
  start(reply({ id: "old" }, 202));
  assert.equal(await lateStart, false);
  assert.equal(calls, 1);
  const lateResult = model.refresh(input);
  start(reply({ id: "current" }, 202));
  while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
  model.clear();
  finish(reply(ready));
  assert.equal(await lateResult, false);
  assert.deepEqual(model.getSnapshot(), { running: false, cancelling: false });
});

test("cancel before the enqueue response cancels the accepted server operation", async () => {
  let start!: (value: ReturnType<typeof reply>) => void;
  let cancelled = false;
  const api = new Api("", null, async (url, options) => {
    if (url.endsWith("/refresh-metadata"))
      return new Promise<ReturnType<typeof reply>>((resolve) => {
        start = resolve;
      });
    assert.equal(options.method, "DELETE");
    assert(url.endsWith("/jobs/operation"));
    cancelled = true;
    return reply(null, 204);
  });
  const model = new MetadataRefresh(api, "film");
  const refreshing = model.refresh(input);
  const cancellation = model.cancel();
  assert.equal(model.getSnapshot().cancelling, true);
  start(reply({ id: "operation" }, 202));
  assert.equal(await cancellation, false);
  assert.equal(await refreshing, false);
  assert.equal(cancelled, true);
  assert.deepEqual(model.getSnapshot(), { running: false, cancelling: false });
});

test("failed cancellation can be retried without starting duplicate provider work", async () => {
  let resume!: () => void;
  let cancels = 0;
  let starts = 0;
  const api = new Api("", null, async (url, options) => {
    if (url.endsWith("/refresh-metadata")) {
      starts++;
      return reply({ id: "operation" }, 202);
    }
    if (options.method === "DELETE") {
      cancels++;
      if (cancels === 1) throw new Error("Connection lost");
      return reply(null, 204);
    }
    return reply({ status: "working" });
  });
  const model = new MetadataRefresh(
    api,
    "film",
    () =>
      new Promise((resolve) => {
        resume = resolve;
      }),
  );
  const refreshing = model.refresh(input);
  while (!resume) await new Promise((resolve) => setTimeout(resolve, 0));
  await assert.rejects(model.cancel(), /Connection lost/);
  assert.deepEqual(model.getSnapshot(), { running: true, cancelling: false });
  resume();
  assert.equal(await refreshing, false);
  assert.equal(await model.cancel(), false);
  assert.equal(starts, 1);
  assert.equal(cancels, 2);
  assert.deepEqual(model.getSnapshot(), { running: false, cancelling: false });
});

test("provider failures and mismatched item results release metadata controls", async () => {
  for (const result of [
    { status: "failed", error: { code: "unavailable", reason: "provider_configuration_changed" } },
    { ...ready, result: { type: "metadata_refreshed", itemId: "another-film" } },
  ]) {
    const api = new Api("", null, async (url) =>
      reply(url.endsWith("/refresh-metadata") ? { id: "operation" } : result),
    );
    const model = new MetadataRefresh(api, "film");
    await assert.rejects(model.refresh(input), {
      code:
        result.status === "failed" ? "provider_configuration_changed" : "invalid_provider_response",
    });
    assert.deepEqual(model.getSnapshot(), { running: false, cancelling: false });
  }
});

test("cancellation racing a completed refresh reports the committed result only once", async () => {
  for (const result of [
    ready,
    { status: "failed", error: { code: "unavailable", reason: "metadata_changed" } },
  ]) {
    let resume!: () => void;
    let cancelled = false;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/refresh-metadata")) return reply({ id: "operation" }, 202);
      if (options.method === "DELETE") {
        cancelled = true;
        return reply({ code: "operation_finished" }, 409);
      }
      return reply(cancelled ? result : { status: "working" });
    });
    const model = new MetadataRefresh(
      api,
      "film",
      () =>
        new Promise((resolve) => {
          resume = resolve;
        }),
    );
    const refreshing = model.refresh(input);
    while (!resume) await new Promise((resolve) => setTimeout(resolve, 0));
    if (result.status === "completed") assert.equal(await model.cancel(), true);
    else
      await assert.rejects(
        model.cancel(),
        (error: unknown) => error instanceof ApiError && error.code === "metadata_changed",
      );
    resume();
    assert.equal(await refreshing, false);
    assert.deepEqual(model.getSnapshot(), { running: false, cancelling: false });
  }
});
