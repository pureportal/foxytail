import test from "node:test";
import assert from "node:assert/strict";
import type {
  Item,
  ReceiverPlayback,
  RemoteCommand,
  RemoteReceiver,
} from "../packages/contracts/src/index.ts";
import { ApiError, type Api } from "../packages/sdk/src/index.ts";
import {
  RemoteControl,
  commandedPlayback,
  receiverPosition,
  takeOverPlayback,
} from "../packages/features/src/remote-control.ts";
import {
  playbackReportDue,
  receiveRemoteCommands,
  reportPlayback,
} from "../packages/features/src/remote-playback.ts";
import { playbackSource, readPlayback } from "../apps/android/src/remoteReceiver.ts";

type Request = (path: string, method?: string, body?: unknown) => Promise<unknown>;

function api(request: Request) {
  return { request } as unknown as Api;
}

const immediately = () => new Promise<void>((resolve) => setImmediate(resolve));

const playing: ReceiverPlayback = {
  itemId: "episode",
  title: "Series",
  subtitle: "Episode 3",
  position: 100,
  duration: 1000,
  paused: false,
  volume: 40,
  audio: [
    { id: "de", label: "German", selected: true },
    { id: "en", label: "English", selected: false },
  ],
  subtitles: [{ id: "en", label: "English", selected: false }],
  hasNext: true,
  hasPrevious: false,
  source: { type: "item", itemId: "episode" },
};

const receiver = (playback: ReceiverPlayback | null): RemoteReceiver =>
  ({ id: "tv", name: "Living room", local: true, playback }) as RemoteReceiver;

test("a television handles received commands in order and keeps listening", async () => {
  const bodies: unknown[] = [];
  const batches: RemoteCommand[][] = [
    [{ type: "item", itemId: "episode" }, { type: "stop" }],
    [{ type: "book", bookId: "book" }],
  ];
  const handled: string[] = [];
  let finished!: () => void;
  const done = new Promise<void>((resolve) => {
    finished = resolve;
  });
  const stop = receiveRemoteCommands(
    api(async (path, method, body) => {
      assert.equal(path, "/api/v1/remote-receivers");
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
    immediately,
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

test("a television reports failures and connects again after waiting", async () => {
  const waits: number[] = [];
  const failures: unknown[] = [];
  let calls = 0;
  let reconnected!: () => void;
  const done = new Promise<void>((resolve) => {
    reconnected = resolve;
  });
  const stop = receiveRemoteCommands(
    api(async () => {
      if (++calls === 1) throw new ApiError("sign_in_required", 401);
      reconnected();
      return new Promise(() => undefined);
    }),
    "Bedroom",
    async () => undefined,
    (error) => failures.push(error),
    async (millis) => {
      waits.push(millis);
    },
  );
  await done;
  stop();
  assert.deepEqual(waits, [5000]);
  assert.equal((failures[0] as ApiError).code, "sign_in_required");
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
    immediately,
  );
  stop();
  release({ commands: [{ type: "stop" }] });
  await immediately();
  assert.deepEqual(handled, []);
});

test("playback is only reported when it differs from what the server can work out", () => {
  const last = { playback: playing, at: 0 };
  const due = (change: Partial<ReceiverPlayback>, at: number) =>
    playbackReportDue(last, { playback: { ...playing, ...change }, at });
  assert.equal(playbackReportDue(null, { playback: null, at: 0 }), true);
  assert.equal(due({ position: 130 }, 30_000), false);
  assert.equal(due({ position: 100 }, 30_000), true);
  assert.equal(due({ position: 101, paused: true }, 1000), true);
  assert.equal(due({ position: 101, volume: 41 }, 1000), true);
  assert.equal(playbackReportDue(last, { playback: null, at: 1000 }), true);
  assert.equal(
    playbackReportDue({ playback: null, at: 0 }, { playback: null, at: 9_000_000 }),
    false,
  );
});

test("a television reports what it plays until it is stopped", async () => {
  const reports: unknown[] = [];
  let stop!: () => void;
  const states = [playing, playing, null, null];
  await new Promise<void>((resolve) => {
    stop = reportPlayback(
      api(async (_path, _method, body) => {
        reports.push((body as { playback: ReceiverPlayback | null }).playback?.title ?? null);
        return undefined;
      }),
      async () => {
        if (states.length === 1) resolve();
        return states.shift() ?? null;
      },
      immediately,
    );
  });
  stop();
  assert.deepEqual(reports, ["Series", null]);
});

test("the shown position moves on while playing and stays inside the video", () => {
  assert.equal(receiverPosition(playing, 5000), 105);
  assert.equal(receiverPosition({ ...playing, paused: true }, 5000), 100);
  assert.equal(receiverPosition(playing, 5_000_000), 1000);
});

test("commands change the shown playback before the television confirms them", () => {
  assert.equal(commandedPlayback(playing, { type: "stop" }), null);
  assert.equal(commandedPlayback(playing, { type: "pause" })?.paused, true);
  assert.equal(commandedPlayback(playing, { type: "skip", seconds: -500 })?.position, 0);
  assert.equal(commandedPlayback(playing, { type: "volume", level: 10 })?.volume, 10);
  const selected = (command: RemoteCommand, kind: "audio" | "subtitles") =>
    commandedPlayback(playing, command)?.[kind].find((track) => track.selected)?.id;
  assert.equal(selected({ type: "audio", track: "en" }, "audio"), "en");
  assert.equal(selected({ type: "subtitles", track: "en" }, "subtitles"), "en");
  assert.equal(selected({ type: "subtitles", track: null }, "subtitles"), undefined);
});

test("the remote keeps a command visible until the television had time to follow", async () => {
  let time = 0;
  const control = new RemoteControl(
    api(async (_path, method) =>
      method === "POST" ? undefined : { items: [receiver(playing)], nextCursor: null },
    ),
    () => time,
  );
  const shown = () => control.getSnapshot().receivers?.[0]?.playback;
  await control.refresh();
  assert.equal(shown()?.paused, false);
  await control.send("tv", { type: "pause" });
  assert.equal(shown()?.paused, true);
  time = 1000;
  await control.refresh();
  assert.equal(shown()?.paused, true);
  time = 4000;
  await control.refresh();
  assert.equal(shown()?.paused, false);
});

test("the remote keeps the last known list when a refresh fails", async () => {
  let reachable = true;
  const control = new RemoteControl(
    api(async () => {
      if (!reachable) throw new ApiError("sign_in_required", 401);
      return { items: [receiver(null)], nextCursor: null };
    }),
  );
  await control.refresh();
  reachable = false;
  await control.refresh();
  const { receivers, error } = control.getSnapshot();
  assert.equal(receivers?.length, 1);
  assert.equal((error as ApiError).code, "sign_in_required");
});

test("continuing on this device stops the television and takes its latest position", async () => {
  const commands: unknown[] = [];
  const request: Request = async (_path, method, body) => {
    if (method === "POST") {
      commands.push(body);
      return undefined;
    }
    const playback = commands.length > 0 ? null : { ...playing, position: 250 };
    return { items: [receiver(playback)], nextCursor: null };
  };
  const taken = await takeOverPlayback(api(request), receiver(playing));
  assert.equal(taken.position, 250);
  assert.deepEqual(commands, [{ command: { type: "stop" } }]);
  await assert.rejects(takeOverPlayback(api(request), receiver(null)), /Nothing is playing/);
});

const player = {
  itemId: "episode",
  position: 10,
  duration: 100,
  paused: false,
  volume: null,
  audio: [],
  subtitles: [],
  hasNext: true,
  hasPrevious: false,
  queued: true,
  fileId: "file",
  fingerprint: "print",
  music: null,
};

const episode = {
  id: "episode",
  title: "Show — S1 E3",
  seriesId: "show",
  episodeId: "e3",
  metadata: { series_title: "Show" },
} as unknown as Item;

test("the television names a source that another device can continue", () => {
  const shuffled = { seriesId: "show", shuffle: true };
  assert.deepEqual(playbackSource(player, episode, shuffled), {
    type: "series",
    seriesId: "show",
    startEpisodeId: "e3",
    order: null,
    orderId: null,
    shuffle: true,
  });
  const other = playbackSource(player, episode, { seriesId: "other", shuffle: true });
  assert.equal(other.type === "series" && other.shuffle, false);
  const movie = { id: "item", title: "Movie", movieId: "movie", metadata: {} } as unknown as Item;
  const source = playbackSource({ ...player, queued: false }, movie, null);
  assert.equal(source.type === "movie" && source.fileId, "file");
  assert.deepEqual(playbackSource({ ...player, queued: false }, episode, null), {
    type: "item",
    itemId: "episode",
  });
  const music = { items: ["a", "b"], position: 1 };
  assert.deepEqual(playbackSource({ ...player, music }, episode, null), {
    type: "music",
    ...music,
  });
});

test("the television looks up a title once while it plays", async () => {
  let lookups = 0;
  const states: (typeof player | null)[] = [player, { ...player, position: 11 }, null];
  const read = readPlayback(
    api(async () => {
      lookups++;
      return episode;
    }),
    async () => JSON.stringify(states.shift()),
    () => null,
  );
  assert.equal((await read())?.title, "Show");
  assert.equal((await read())?.position, 11);
  assert.equal(await read(), null);
  assert.equal(lookups, 1);
});
