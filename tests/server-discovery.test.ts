import assert from "node:assert/strict";
import { test } from "node:test";
import { discoveryResults } from "../packages/sdk/src/server-discovery.ts";
import { ServerDiscovery } from "../packages/features/src/server-discovery.ts";

const server = {
  server_id: "00000000-0000-4000-8000-000000000001",
  origin: "https://media.example",
  name: "Home",
};

function pending<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((success, failure) => {
    resolve = success;
    reject = failure;
  });
  return { promise, resolve, reject };
}

test("discovery accepts bounded canonical hints and rejects credential URLs, identity conflicts and hidden names", () => {
  assert.deepEqual(discoveryResults([server, server]), { servers: [server], conflicts: [] });
  for (const entry of [
    null,
    { ...server, origin: "http://media.example" },
    { ...server, origin: "https://secret@media.example" },
    { ...server, origin: "https://media.example/#token" },
    { ...server, origin: "https://media.example/" },
    { ...server, name: "Home\u202e" },
    { ...server, name: "a".repeat(81) },
    { ...server, server_id: "00000000-0000-0000-0000-000000000000" },
  ]) {
    assert.throws(() => discoveryResults([entry]));
  }
  assert.throws(() => discoveryResults(Array(33).fill(server)));
  const other = { ...server, origin: "https://other.example" };
  assert.deepEqual(
    discoveryResults([
      server,
      { ...server, server_id: "00000000-0000-4000-8000-000000000002" },
      server,
      other,
    ]),
    { servers: [other], conflicts: [server.origin] },
  );
});

test("conflicting advertisements remove only their address and explain manual verification", async () => {
  const other = { ...server, origin: "https://other.example" };
  const discovery = new ServerDiscovery(
    async () => [server, { ...server, server_id: "00000000-0000-4000-8000-000000000002" }, other],
    async () => {},
  );
  await discovery.search();
  assert.deepEqual(discovery.getSnapshot().servers, [other]);
  assert.match(
    discovery.getSnapshot().error,
    /Conflicting server identities for https:\/\/media\.example/,
  );
  assert.equal(discovery.getSnapshot().complete, true);
});

test("discovery cancellation waits for native shutdown and discards a delayed result", async () => {
  const result = pending<unknown>();
  const stopped = pending<void>();
  let searches = 0;
  const discovery = new ServerDiscovery(
    () => {
      searches++;
      return result.promise;
    },
    () => stopped.promise,
  );
  const searching = discovery.search();
  await discovery.search();
  assert.equal(searches, 1);
  const cancelling = discovery.cancel();
  assert.equal(discovery.getSnapshot().cancelling, true);
  await discovery.search();
  assert.equal(searches, 1);
  result.resolve([server]);
  await searching;
  assert.deepEqual(discovery.getSnapshot().servers, []);
  stopped.resolve();
  await cancelling;
  assert.equal(discovery.getSnapshot().cancelling, false);
  assert.equal(discovery.getSnapshot().complete, false);
  assert.equal(discovery.getSnapshot().error, "");
});

test("discovery reports permission and shutdown failures and allows another explicit search", async () => {
  let attempt = 0;
  const discovery = new ServerDiscovery(
    async () => {
      if (++attempt === 1)
        throw Object.assign(new Error("Permission denied"), {
          code: "local_network_permission_required",
        });
      return [server];
    },
    async () => {},
  );
  await discovery.search();
  assert.match(discovery.getSnapshot().error, /system settings/);
  await discovery.search();
  assert.deepEqual(discovery.getSnapshot().servers, [server]);
  const result = pending<unknown>();
  const failure = new ServerDiscovery(
    () => result.promise,
    async () => {
      throw new Error("Stop failed");
    },
  );
  const searching = failure.search();
  await failure.cancel();
  assert.match(failure.getSnapshot().error, /Could not stop/);
  result.reject("discovery_cancelled");
  await searching;
  assert.match(failure.getSnapshot().error, /Could not stop/);
});
