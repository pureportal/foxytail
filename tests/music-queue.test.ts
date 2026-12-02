import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { MusicQueue } from "../packages/features/src/music-queue.ts";
import type { MusicQueue as Queue } from "../packages/contracts/src/index.ts";

function fixture() {
  let persisted: Queue = {
    revision: 0,
    items: ["a", "b", "c"],
    position: 0,
    repeat_mode: "off",
    shuffle: false,
  };
  let reject = false;
  let readGate: Promise<void> | null = null;
  const writes: Queue[] = [];
  const actions: unknown[] = [];
  let result: { queue: Queue; item_id: string | null } | null = null;
  const api = new Api("https://music.example", "token", async (path, options) => {
    if (options.method === "PUT" || options.method === "POST") {
      if (reject) return { ok: false, status: 403, json: async () => ({ error: "forbidden" }) };
      const input = JSON.parse(options.body as string);
      if (input.revision !== persisted.revision)
        return { ok: false, status: 409, json: async () => ({ error: "queue_changed" }) };
      if (path.endsWith("/navigate")) {
        actions.push(input.action);
        const next = result ?? {
          queue: { ...persisted, revision: persisted.revision + 1, position: 1 },
          item_id: persisted.items[1] ?? null,
        };
        persisted = next.queue;
        result = null;
        writes.push(persisted);
        return { ok: true, status: 200, json: async () => next };
      }
      persisted = { ...input, revision: input.revision + 1 };
      writes.push(persisted);
    } else if (readGate) await readGate;
    return { ok: true, status: 200, json: async () => persisted };
  });
  return {
    model: new MusicQueue(api),
    api,
    writes,
    actions,
    holdReads: () => {
      let resolveRead!: () => void;
      readGate = new Promise<void>((resolve) => {
        resolveRead = resolve;
      });
      return () => {
        readGate = null;
        resolveRead();
      };
    },
    fail: (value: boolean) => {
      reject = value;
    },
    respond: (queue: Queue, item_id: string | null) => {
      result = { queue, item_id };
    },
  };
}

test("queue navigation accepts the server result and sends the captured revision and completion state", async () => {
  const { model, api, actions, respond } = fixture();
  await model.restore();
  respond({ ...model.getSnapshot().queue, revision: 1, position: 1 }, "b");
  assert.equal(await model.advance(1, true), "b");
  assert.deepEqual(actions, [{ type: "advance", direction: 1, ended: true }]);
  respond({ ...model.getSnapshot().queue, revision: 2, position: 2 }, null);
  assert.equal(await model.advance(1, true), null);
  assert.equal(model.getSnapshot().queue.position, 2);
  const restarted = new MusicQueue(api);
  await restarted.restore();
  assert.deepEqual(restarted.getSnapshot().queue, model.getSnapshot().queue);
});

test("repeat and shuffle use canonical server operations and preserve the returned order", async () => {
  const { model, actions, respond } = fixture();
  await model.restore();
  respond({ ...model.getSnapshot().queue, revision: 1, repeat_mode: "one" }, "a");
  await model.setRepeat("one");
  respond(
    { ...model.getSnapshot().queue, revision: 2, items: ["a", "c", "b"], shuffle: true },
    "a",
  );
  await model.setShuffle(true);
  assert.deepEqual(actions, [
    { type: "repeat", mode: "one" },
    { type: "shuffle", enabled: true },
  ]);
  assert.deepEqual(model.getSnapshot().queue.items, ["a", "c", "b"]);
});

test("queue writes serialize rapid edits and recover from a failed save without losing state", async () => {
  const { model, writes, fail } = fixture();
  await model.restore();
  await Promise.all([model.enqueue(["d"]), model.enqueue(["e"]), model.advance(1)]);
  assert.deepEqual(model.getSnapshot().queue.items, ["a", "b", "c", "d", "e"]);
  assert.equal(writes.length, 3);
  const before = model.getSnapshot().queue;
  fail(true);
  await assert.rejects(model.clear(), /forbidden/);
  assert.deepEqual(model.getSnapshot().queue, before);
  assert.equal(model.getSnapshot().busy, false);
  fail(false);
  await model.clear();
  assert.equal(model.getSnapshot().queue.items.length, 0);
  await assert.rejects(model.select(0), /Choose a track/);
  assert.equal(model.getSnapshot().busy, false);
});

test("a stale restored queue cannot overwrite a newer accepted edit", async () => {
  const { model, api } = fixture();
  const other = new MusicQueue(api);
  await model.restore();
  await other.restore();
  await model.enqueue(["d"]);
  await assert.rejects(other.clear(), /queue_changed/);
  assert.equal(other.getSnapshot().busy, false);
  await other.restore();
  assert.deepEqual(other.getSnapshot().queue.items, ["a", "b", "c", "d"]);
});

test("background refresh preserves control availability while queue edits remain serialized", async () => {
  const { model, actions, holdReads } = fixture();
  await model.restore();
  const releaseRead = holdReads();
  const refresh = model.restore({ background: true });
  try {
    assert.equal(model.getSnapshot().busy, false);
    const edit = model.setRepeat("all");
    assert.equal(model.getSnapshot().busy, true);
    assert.deepEqual(actions, []);
    releaseRead();
    await Promise.all([refresh, edit]);
    assert.equal(model.getSnapshot().busy, false);
    assert.deepEqual(actions, [{ type: "repeat", mode: "all" }]);
  } finally {
    releaseRead();
    await refresh;
  }
});
