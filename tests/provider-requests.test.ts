import assert from "node:assert/strict";
import { test } from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { ProviderRequests } from "../packages/features/src/provider-requests.ts";

const input = {
  integrationId: "provider",
  query: "Film",
  kind: "movie",
  locale: "en",
  page: 1,
  entity: null,
};
const reference = { entity: "movie", id: "42", locale: "en" };
const page = {
  page: 1,
  nextPage: null,
  items: [
    {
      provider: "tmdb",
      reference,
      kind: "movie",
      title: "Film",
      originalTitle: null,
      year: 2026,
      artist: null,
      disambiguation: null,
    },
  ],
};
const reply = (value: unknown) => ({ ok: true, status: 200, json: async () => value });

test("late provider searches cannot replace a new selection or a cleared profile", async () => {
  let resolve!: (value: ReturnType<typeof reply>) => void;
  let starts = 0;
  const api = new Api("", null, async (url) => {
    if (url.endsWith("/title-searches")) {
      starts += 1;
      if (starts === 1)
        return new Promise((done) => {
          resolve = done;
        });
      return reply({ id: "current" });
    }
    return reply({ id: "current", status: "completed", result: { type: "search", page } });
  });
  const model = new ProviderRequests(api);
  const old = model.search(input);
  await model.search({ ...input, query: "Other" });
  resolve(reply({ id: "old" }));
  await old;
  assert.deepEqual(model.getSnapshot().page, page);
  model.clear();
  assert.equal(model.getSnapshot().page, null);
});

test("request resolution waits for a real request and cancellation cannot publish a late result", async () => {
  let polls = 0;
  let deleted = false;
  const api = new Api("", null, async (url, options) => {
    if (url.endsWith("/from-provider")) return reply({ id: "operation" });
    if (options.method === "DELETE") {
      deleted = true;
      return { ...reply(null), status: 204 };
    }
    polls += 1;
    return reply(
      polls === 1
        ? { status: "working" }
        : {
            status: "completed",
            result: { type: "request", request: { id: "request", status: "awaiting_approval" } },
          },
    );
  });
  const model = new ProviderRequests(api, async () => {});
  assert.deepEqual(
    await model.request({
      integrationId: "provider",
      reference,
      kind: "movie",
      scope: { type: "title" },
    }),
    { id: "request", status: "awaiting_approval" },
  );
  let resume!: () => void;
  polls = 0;
  const cancelled = new ProviderRequests(
    api,
    () =>
      new Promise((done) => {
        resume = done;
      }),
  );
  const pending = cancelled.request({
    integrationId: "provider",
    reference,
    kind: "movie",
    scope: { type: "title" },
  });
  while (!resume) await new Promise((done) => setTimeout(done, 0));
  await cancelled.cancel();
  resume();
  assert.equal(await pending, null);
  assert.equal(deleted, true);
  assert.equal(cancelled.getSnapshot().requesting, false);
});

test("provider failures release the controls and preserve the operation error code", async () => {
  const api = new Api("", null, async (url) =>
    reply(
      url.endsWith("/title-searches")
        ? { id: "operation" }
        : {
            status: "failed",
            error: { code: "unavailable", reason: "provider_scope_unavailable" },
          },
    ),
  );
  const model = new ProviderRequests(api);
  await assert.rejects(model.search(input), { code: "provider_scope_unavailable" });
  assert.equal(model.getSnapshot().searching, false);
});
