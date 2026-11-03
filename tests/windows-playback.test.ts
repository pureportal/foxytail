import assert from "node:assert/strict";
import test from "node:test";
import { startWindowsPlayback, type NativeInvoke } from "../apps/web/src/windowsPlayback.ts";

const source = {
  origin: "https://media.example",
  mediaUrl: "https://media.example/api/v1/playback/sessions/test/original?ticket=test",
  sessionId: "test-session",
  position: 42,
};

test("native startup resumes the scoped session before reporting readiness", async () => {
  const commands: Array<{ command: string; args: Record<string, unknown> }> = [];
  const snapshot = {
    position: 0,
    duration: 120,
    paused: false,
    hardware_decoder: "d3d11va",
    ended: false,
  };
  const invoke: NativeInvoke = async <T>(command: string, args: Record<string, unknown>) => {
    commands.push({ command, args });
    return (command === "player_snapshot" ? snapshot : undefined) as T;
  };
  assert.deepEqual(await startWindowsPlayback(invoke, source, () => false), {
    engine: "native",
    snapshot,
  });
  assert.deepEqual(
    commands.map(({ command }) => command),
    ["load_player", "player_snapshot", "control_player"],
  );
  assert.deepEqual(commands[2]!.args, {
    action: "seek",
    position: 42,
    sessionId: source.sessionId,
  });
});

test("browser playback waits for native shutdown after startup fails", async () => {
  let finishStop!: () => void;
  const stopped = new Promise<void>((resolve) => {
    finishStop = resolve;
  });
  const invoke: NativeInvoke = async <T>(command: string, args: Record<string, unknown>) => {
    if (command === "load_player") throw new Error("Native player unavailable");
    assert.equal(command, "control_player");
    assert.deepEqual(args, { action: "stop", sessionId: source.sessionId });
    await stopped;
    return undefined as T;
  };
  let settled = false;
  const startup = startWindowsPlayback(invoke, source, () => false).then((value) => {
    settled = true;
    return value;
  });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(settled, false);
  finishStop();
  assert.deepEqual(await startup, { engine: "html", reason: "Native player unavailable" });
});

test("a failed native shutdown prevents a second player from starting", async () => {
  const invoke: NativeInvoke = async (command) => {
    throw new Error(command === "load_player" ? "Startup failed" : "Shutdown failed");
  };
  await assert.rejects(
    startWindowsPlayback(invoke, source, () => false),
    /Shutdown failed/,
  );
});

test("cancellation stops late native startup without selecting a replacement player", async () => {
  let finishLoad!: () => void;
  let cancelled = false;
  const loaded = new Promise<void>((resolve) => {
    finishLoad = resolve;
  });
  const commands: string[] = [];
  const invoke: NativeInvoke = async <T>(command: string) => {
    commands.push(command);
    if (command === "load_player") await loaded;
    return undefined as T;
  };
  const startup = startWindowsPlayback(invoke, source, () => cancelled);
  cancelled = true;
  finishLoad();
  assert.equal(await startup, null);
  assert.deepEqual(commands, ["load_player", "control_player"]);
});

test("native startup timeout uses a monotonic clock", async (context) => {
  let ticks = 0;
  context.mock.method(performance, "now", () => (ticks++ === 0 ? 0 : 20_000));
  context.mock.method(Date, "now", () => 0);
  const commands: string[] = [];
  const invoke: NativeInvoke = async <T>(command: string) => {
    commands.push(command);
    return undefined as T;
  };
  assert.deepEqual(await startWindowsPlayback(invoke, source, () => false), {
    engine: "html",
    reason: "Native playback did not start.",
  });
  assert.deepEqual(commands, ["load_player", "control_player"]);
});
