import test from "node:test";
import assert from "node:assert/strict";
import type { Api } from "../packages/sdk/src/index.ts";
import { VideoQueue, startFromEpisode } from "../packages/features/src/video-queue.ts";

const queue = (revision: number, status = "ready") => ({
  id: "queue",
  revision,
  status,
  current: { itemId: "item" },
});
function api(request: (path: string, method?: string, body?: unknown) => Promise<unknown>) {
  const value = { request, sessionClient: () => value };
  return value as unknown as Api;
}
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("playing from an episode follows the order it was picked in", async () => {
  const bodies: unknown[] = [];
  const model = new VideoQueue(
    api(async (_path, _method, body) => {
      if (body) bodies.push(body);
      return queue(1, "complete");
    }),
  );
  for (const order of ["aired", "absolute", "story"])
    await model.start("series", startFromEpisode(order, { id: "episode" }));
  const start = { revision: 1, seriesId: "series", startEpisodeId: "episode" };
  assert.deepEqual(bodies, [
    { ...start, order: "aired" },
    { ...start, order: "absolute" },
    { ...start, orderId: "story" },
  ]);
});

test("queue attachment precedes navigation and every command uses the latest revision", async () => {
  const held = deferred<unknown>();
  const commands: Array<{ path: string; body: unknown }> = [];
  const model = new VideoQueue(
    api(async (path, _method, body) => {
      commands.push({ path, body });
      if (path.endsWith("/claim")) return { queue: queue(3), leaseId: "lease", itemId: "item" };
      if (path.endsWith("/attach")) return held.promise;
      if (path.endsWith("/navigate")) return { queue: queue(5), leaseId: "lease", itemId: "next" };
      if (path.includes("/items/"))
        return { id: path.split("/").at(-1), watched: false, position: 12 };
      return queue(body ? 2 : 1);
    }),
  );
  const started = (await model.start("series"))!;
  assert.equal(started.item.position, 12);
  const attaching = model.attach(started.player, "playback");
  const next = model.advance(started.player, 1, true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(
    commands.some((call) => call.path.endsWith("/navigate")),
    false,
  );
  held.resolve(queue(4, "playing"));
  await attaching;
  assert.equal((await next)?.item.id, "next");
  assert.deepEqual(commands.find((call) => call.path.endsWith("/navigate"))?.body, {
    control: { queueId: "queue", leaseId: "lease", revision: 4 },
    direction: 1,
    completed: true,
  });
});

test("profile clear discards a held restore and rejects controls from the previous player", async () => {
  const held = deferred<unknown>();
  let holding = false;
  let writes = 0;
  const model = new VideoQueue(
    api(async (path, method) => {
      if (method === "POST") writes++;
      if (path.endsWith("/claim")) return { queue: queue(2), leaseId: "lease", itemId: "item" };
      if (path.includes("/items/")) return { id: "item", watched: true, position: 25 };
      if (holding) return held.promise;
      return queue(1);
    }),
  );
  const started = (await model.start())!;
  assert.equal(started.item.position, 0);
  holding = true;
  const restoring = model.restore();
  await new Promise((resolve) => setImmediate(resolve));
  model.clear();
  held.resolve(queue(100, "playing"));
  await restoring;
  assert.equal(model.getSnapshot().queue, null);
  await assert.rejects(model.advance(started.player, 1), /Playback changed/);
  assert.equal(writes, 1);
});

test("shuffling a series asks the server for a random queue and plays its first episode", async () => {
  const commands: Array<{ path: string; body: unknown }> = [];
  const model = new VideoQueue(
    api(async (path, _method, body) => {
      commands.push({ path, body });
      if (path.endsWith("/claim")) return { queue: queue(3), leaseId: "lease", itemId: "item" };
      if (path.includes("/items/")) return { id: "item", watched: true, position: 25 };
      return queue(body ? 2 : 1);
    }),
  );
  const started = (await model.start("series", { shuffle: true }))!;
  assert.deepEqual([started.item.id, started.item.position], ["item", 0]);
  assert.deepEqual(commands[1], {
    path: "/api/v1/video-queues/current",
    body: { revision: 1, seriesId: "series", shuffle: true },
  });
});

test("missing episodes remain blocked without claiming or fetching another item", async () => {
  const paths: string[] = [];
  const model = new VideoQueue(
    api(async (path) => {
      paths.push(path);
      return { ...queue(7, "blocked"), reason: "episode_unavailable" };
    }),
  );
  assert.equal(await model.start(), null);
  assert.deepEqual(paths, ["/api/v1/video-queues/current"]);
  assert.equal(model.getSnapshot().queue?.status, "blocked");
});

test("a changed player cannot attach a held playback session after a new start", async () => {
  const held = deferred<unknown>();
  let claims = 0;
  const model = new VideoQueue(
    api(async (path) => {
      if (path.endsWith("/claim"))
        return { queue: queue(++claims), leaseId: `lease-${claims}`, itemId: "item" };
      if (path.endsWith("/attach")) return held.promise;
      if (path.includes("/items/")) return { id: "item" };
      return queue(0);
    }),
  );
  const old = (await model.start())!;
  const attaching = model.attach(old.player, "old-session");
  await new Promise((resolve) => setImmediate(resolve));
  const starting = model.start();
  held.resolve(queue(2, "playing"));
  await assert.rejects(attaching, /Playback changed/);
  const current = (await starting)!;
  assert.notEqual(old.player.lease, current.player.lease);
  await assert.rejects(model.advance(old.player, 1), /Playback changed/);
});
