import test from "node:test";
import assert from "node:assert/strict";
import type { RemoteCommand } from "../packages/contracts/src/index.ts";
import { ApiError, type Api } from "../packages/sdk/src/index.ts";
import {
  receiveRemoteCommands,
  watchRemoteReceivers,
} from "../packages/features/src/remote-playback.ts";

function api(request: (path: string, method?: string, body?: unknown) => Promise<unknown>) {
  return { request } as unknown as Api;
}

test("a television handles received commands in order and keeps listening", async () => {
  const bodies: unknown[] = [];
  const batches: RemoteCommand[][] = [
    [{ type: "item", item_id: "episode" }, { type: "stop" }],
    [{ type: "book", book_id: "book" }],
  ];
  const handled: string[] = [];
  let finished!: () => void;
  const done = new Promise<void>((resolve) => {
    finished = resolve;
  });
  const stop = receiveRemoteCommands(
    api(async (path, method, body) => {
      assert.equal(path, "/api/v1/remote/receiver");
      assert.equal(method, "POST");
      bodies.push(body);
      const commands = batches.shift();
      if (!commands) {
        finished();
        return new Promise(() => undefined);
      }
      return { commands };
    }),
    "Living room",
    async (command) => {
      handled.push(command.type);
      if (command.type === "stop") throw new Error("Stop failed");
    },
    (error) => handled.push(`failed:${(error as Error).message}`),
  );
  await done;
  stop();
  assert.deepEqual(handled, ["item", "stop", "failed:Stop failed", "book"]);
  assert.deepEqual(bodies, [
    { name: "Living room" },
    { name: "Living room" },
    { name: "Living room" },
  ]);
});

test("a stopped television ignores commands that arrive afterwards", async () => {
  let release!: (value: unknown) => void;
  const handled: RemoteCommand[] = [];
  const stop = receiveRemoteCommands(
    api(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    ),
    "Bedroom",
    async (command) => {
      handled.push(command);
    },
    (error) => assert.fail(String(error)),
  );
  stop();
  release({ commands: [{ type: "stop" }] });
  await new Promise((resolve) => setTimeout(resolve, 0));
  assert.deepEqual(handled, []);
});

test("the television list reports failures and stops refreshing when closed", async () => {
  const failures: unknown[] = [];
  let calls = 0;
  const stop = watchRemoteReceivers(
    api(async () => {
      calls++;
      throw new ApiError("sign_in_required", 401);
    }),
    () => assert.fail("No receivers expected"),
    (error) => failures.push(error),
  );
  await new Promise((resolve) => setTimeout(resolve, 0));
  stop();
  assert.equal(calls, 1);
  assert.equal((failures[0] as ApiError).code, "sign_in_required");
});
