import type { ReleasePolicy } from "@foxytail/contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { ReleaseSearch } from "../packages/features/src/release-search.ts";

const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});
const input = {
  indexer_id: "indexer",
  policy: {
    tier: "balanced" as const,
    target_resolution: null,
    format: "flac" as const,
    min_size: null,
    max_size: null,
    language: null,
    required_words: [],
    excluded_words: [],
    preferred_groups: [],
  } as unknown as ReleasePolicy,
};
const ready = {
  state: "ready",
  result: {
    type: "release_search",
    request_id: "request",
    search: { id: "search", total: 0, candidates: [], next_offset: null },
  },
};

test("continuations preserve the stored search and provider offset", async () => {
  for (const id of ["search", "other-search"]) {
    const api = new Api("", null, async (url, options) => {
      if (options.method === "POST") {
        assert.equal(url, "/api/v1/requests/request/release-search/search/next");
        assert.deepEqual(JSON.parse(options.body as string), { offset: 100 });
        return reply({ id: "operation" }, 202);
      }
      return reply({
        ...ready,
        result: { ...ready.result, search: { ...ready.result.search, id } },
      });
    });
    const model = new ReleaseSearch(api, "request", async () => {});
    if (id === "search") assert.deepEqual(await model.more(id, 100), ready.result.search);
    else await assert.rejects(model.more("search", 100), { code: "invalid_provider_response" });
  }
});

test("release searches follow queued work and require the selected request's result", async () => {
  for (const request of ["request", "other"]) {
    let polls = 0;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/release-search")) {
        assert.equal(options.method, "POST");
        assert.equal(url, `/api/v1/requests/${request}/release-search`);
        assert.deepEqual(JSON.parse(options.body as string), input);
        return reply({ id: "operation" }, 202);
      }
      assert.equal(url, "/api/v1/provider-operations/operation");
      return reply(++polls < 2 ? { state: "queued" } : ready);
    });
    const search = new ReleaseSearch(api, request, async () => {});
    if (request === "request") assert.deepEqual(await search.search(input), ready.result.search);
    else await assert.rejects(search.search(input), { code: "invalid_provider_response" });
    assert.equal(search.getSnapshot().running, false);
  }
});

test("cancelled and closed release reviews reject delayed results", async () => {
  for (const action of ["cancel", "close"]) {
    let finish!: (value: ReturnType<typeof reply>) => void;
    let cancelled = false;
    const api = new Api("", null, async (url, options) => {
      if (url.endsWith("/release-search")) return reply({ id: "operation" }, 202);
      if (options.method === "DELETE") {
        cancelled = true;
        return reply(null, 204);
      }
      return new Promise<ReturnType<typeof reply>>((resolve) => {
        finish = resolve;
      });
    });
    const search = new ReleaseSearch(api, "request");
    const pending = search.search(input);
    while (!finish) await new Promise((resolve) => setTimeout(resolve, 0));
    if (action === "cancel") assert.equal(await search.cancel(), null);
    else search.clear();
    finish(reply(ready));
    assert.equal(await pending, null);
    assert.equal(cancelled, action === "cancel");
  }
});

test("failed release searches release controls and allow retry", async () => {
  let failed = true;
  const api = new Api("", null, async (url) =>
    reply(
      url.endsWith("/release-search")
        ? { id: "operation" }
        : failed
          ? { state: "failed", error_code: "request_changed" }
          : ready,
    ),
  );
  const search = new ReleaseSearch(api, "request");
  await assert.rejects(search.search(input), { code: "request_changed" });
  assert.equal(search.getSnapshot().running, false);
  failed = false;
  assert.deepEqual(await search.search(input), ready.result.search);
});
