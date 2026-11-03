import type { ReleasePolicy } from "@foxytail/contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { AcquisitionSchedule } from "../packages/features/src/acquisition-schedule.ts";
import { releasePolicy } from "../packages/features/src/release-policy.ts";
import type { SearchMonitor } from "@foxytail/contracts";

const reply = (value: unknown, status = 200) => ({
  ok: status < 400,
  status,
  json: async () => value,
});
function saved(): SearchMonitor {
  return {
    request_id: "request",
    generation: "first",
    indexer_id: "indexer",
    enabled: true,
    interval_seconds: 3600,
    next_search_at: new Date(Date.now() + 3600000).toISOString(),
    last_search_at: null,
    last_error: null,
    automatic: {
      downloader_id: "downloader",
      library_id: "library",
      folder_id: null,
      category: "movies",
    },
    policy: {
      tier: "balanced",
      target_resolution: 1080,
      format: "video1080p",
      min_size: 1048576,
      max_size: 1073741824,
      language: "English",
      required_words: ["Extended"],
      excluded_words: ["CAM"],
      preferred_groups: ["TEAM"],
    } as ReleasePolicy,
  };
}

test("schedules preserve every preference and use the loaded generation", async () => {
  let current = saved();
  let writes = 0;
  const model = new AcquisitionSchedule(
    new Api("", null, async (url, options) => {
      assert.equal(url, "/api/v1/requests/request/search-monitor");
      if (options.method === "PUT") {
        const body = JSON.parse(options.body as string);
        assert.equal(body.generation, "first");
        assert.deepEqual(body.policy, current.policy);
        assert.deepEqual(body.automatic, current.automatic);
        writes++;
        current = { ...current, generation: "second" };
        return reply(current);
      }
      return reply(current);
    }),
    "request",
  );
  model.accept(current, "other");
  assert.equal(await model.save(), true);
  assert.equal(writes, 1);
  assert.equal(model.getSnapshot().monitor?.generation, "second");
  assert.deepEqual(releasePolicy(model.getSnapshot().draft.policy), current.policy);
});

test("conflicting edits require an explicit choice and retain unsaved preferences", async () => {
  let current = saved();
  let reject = true;
  const bodies: unknown[] = [];
  const model = new AcquisitionSchedule(
    new Api("", null, async (_url, options) => {
      if (options.method === "PUT") {
        const body = JSON.parse(options.body as string);
        bodies.push(body);
        if (reject) return reply({ error: "search_monitor_changed" }, 409);
        current = {
          ...current,
          ...body,
          generation: "third",
          next_search_at: current.next_search_at,
        };
        return reply(current);
      }
      return reply(current);
    }),
    "request",
  );
  model.accept(current, "indexer");
  model.edit({ interval: "15", category: "my-category" });
  await assert.rejects(model.save(), { code: "search_monitor_changed" });
  assert.equal(model.getSnapshot().conflict, true);
  assert.equal(model.getSnapshot().draft.category, "my-category");
  await assert.rejects(model.save(), /Resolve/);
  assert.equal(bodies.length, 1);
  current = { ...current, generation: "second", interval_seconds: 1800 };
  await model.reload(true);
  assert.equal(model.getSnapshot().draft.interval, "15");
  reject = false;
  assert.equal(await model.save(), true);
  assert.equal((bodies[1] as { generation: string }).generation, "second");
  current = { ...current, generation: "fourth", interval_seconds: 600 };
  await model.reload(false);
  assert.equal(model.getSnapshot().draft.interval, "10");
});

test("turning off repeated searches also turns off automatic selection and validates targets", async () => {
  let calls = 0;
  const model = new AcquisitionSchedule(
    new Api("", null, async () => {
      calls++;
      return reply(null);
    }),
    "request",
  );
  model.accept(null, "indexer");
  model.edit({ repeat: true, automatic: true });
  await assert.rejects(model.save(), /downloader/);
  assert.equal(calls, 0);
  model.edit({ downloader: "sab", library: "library", category: "é".repeat(65) });
  await assert.rejects(model.save(), /128 bytes/);
  assert.equal(calls, 0);
  model.edit({ category: "x\u0085y" });
  await assert.rejects(model.save(), /control characters/);
  model.edit({ repeat: false });
  assert.equal(model.getSnapshot().draft.automatic, false);
});

test("late responses cannot restore a closed schedule and saves use the committed generation", async () => {
  let finish!: (value: ReturnType<typeof reply>) => void;
  const model = new AcquisitionSchedule(
    new Api(
      "",
      null,
      async () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    ),
    "request",
  );
  model.accept(saved(), "indexer");
  const pending = model.reload();
  model.clear();
  finish(reply(saved()));
  assert.equal(await pending, false);
  assert.equal(model.getSnapshot().loaded, false);
  let reads = 0;
  const current = saved();
  const concurrent = new AcquisitionSchedule(
    new Api("", null, async (_url, options) => {
      if (options.method === "PUT") return reply({ ...current, generation: "committed" });
      reads++;
      return reply({ ...current, generation: "other", interval_seconds: 600 });
    }),
    "request",
  );
  concurrent.accept(current, "indexer");
  assert.equal(await concurrent.save(), true);
  assert.equal(reads, 0);
  assert.equal(concurrent.getSnapshot().monitor?.generation, "committed");
  assert.equal(concurrent.getSnapshot().draft.interval, "60");
});

test("schedule status updates preserve drafts and detect another editor without adopting its generation", async () => {
  let current = saved();
  const model = new AcquisitionSchedule(new Api("", null, async () => reply(current)), "request");
  model.accept(current, "indexer");
  model.edit({ interval: "15" });
  current = { ...current, last_error: "automatic_selection_ambiguous" };
  await model.refreshStatus();
  assert.equal(model.getSnapshot().monitor?.last_error, "automatic_selection_ambiguous");
  assert.equal(model.getSnapshot().draft.interval, "15");
  current = { ...current, generation: "other", interval_seconds: 600 };
  await model.refreshStatus();
  assert.equal(model.getSnapshot().conflict, true);
  assert.equal(model.getSnapshot().monitor?.generation, "first");
  assert.equal(model.getSnapshot().draft.interval, "15");
});

test("a pending save serializes writes and cannot restore a cleared review", async () => {
  let finish!: (value: ReturnType<typeof reply>) => void;
  let posts = 0;
  const model = new AcquisitionSchedule(
    new Api("", null, async () => {
      posts++;
      return new Promise((resolve) => {
        finish = resolve;
      });
    }),
    "request",
  );
  const current = saved();
  model.accept(current, "indexer");
  const first = model.save();
  assert.equal(await model.save(), false);
  assert.equal(posts, 1);
  model.clear();
  finish(reply({ ...current, generation: "committed" }));
  assert.equal(await first, false);
  assert.equal(model.getSnapshot().loaded, false);
});
