import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActiveStream, ClientTelemetry, ServerLoad } from "@foxytail/contracts";
import {
  formatBitrate,
  serverHints,
  streamHints,
} from "../packages/features/src/playback-activity.ts";

const now = Date.parse("2026-11-20T10:00:00Z");
const idleServer: ServerLoad = { cpu: 0.2, cores: 8, load: 1, memoryUsed: 1, memoryTotal: 10 };

function stream(
  telemetry: Partial<ClientTelemetry> | null,
  encoding: ActiveStream["encoding"] = null,
): ActiveStream {
  return {
    record: {
      id: "record",
      title: "Arrival",
      kind: "movie",
      deviceName: "Living room",
      viewers: ["Alex"],
      mode: "video-transcode",
      startedAt: "2026-11-20T09:30:00Z",
      updatedAt: "2026-11-20T09:59:55Z",
      live: true,
      startPosition: 0,
      position: 1800,
      duration: 7000,
      completed: false,
      stalls: 0,
      stallMs: 0,
      frames: 0,
      droppedFrames: 0,
    },
    output: {
      delivery: "hls-fmp4",
      reasonCodes: [],
      videoCodec: "h264",
      audioCodec: "aac",
      width: 1920,
      height: 1080,
      videoBitrate: 8_000_000,
    },
    encoding,
    telemetry: telemetry && {
      paused: false,
      stalls: 0,
      stallMs: 0,
      frames: 250,
      droppedFrames: 0,
      ...telemetry,
    },
    telemetryAt: telemetry ? "2026-11-20T09:59:55Z" : null,
  };
}

const codes = (value: ActiveStream, server = idleServer) =>
  streamHints(value, server, now).map((hint) => hint.code);

test("a healthy stream has no hints", () => {
  assert.deepEqual(
    codes(stream({ bandwidth: 40_000_000, bitrate: 8_000_000, bufferMs: 20_000 })),
    [],
  );
});

test("slow conversion blames the server and names the CPU when it is busy", () => {
  const slow = stream(
    { stalls: 2, stallMs: 4000 },
    {
      state: "building",
      speed: 0.7,
      fps: 17,
      encodedUntil: 1802,
    },
  );
  const hints = streamHints(slow, { ...idleServer, cpu: 0.97 }, now);
  assert.deepEqual(
    hints.map((hint) => hint.code),
    ["server_too_slow"],
  );
  assert.equal(hints[0]!.label, "Server CPU too slow");
  assert.equal(hints[0]!.detail, "Converting at 0.70× real time");
  assert.equal(streamHints(slow, idleServer, now)[0]!.label, "Server converts too slowly");
  const ahead = stream({}, { state: "building", speed: 0.7, fps: 17, encodedUntil: 2400 });
  assert.deepEqual(codes(ahead), []);
});

test("low bandwidth is reported with what is available and needed", () => {
  const hints = streamHints(
    stream({ bandwidth: 6_000_000, bitrate: 8_000_000, stalls: 1 }),
    idleServer,
    now,
  );
  assert.deepEqual(
    hints.map((hint) => hint.code),
    ["network_too_slow"],
  );
  assert.equal(hints[0]!.detail, "6.0 Mbit/s available, 8.0 Mbit/s needed");
});

test("device problems: dropped frames, software decoding, busy CPU", () => {
  const hints = streamHints(
    stream({ frames: 200, droppedFrames: 30, decoder: "software", cpu: 0.95 }),
    idleServer,
    now,
  );
  assert.deepEqual(
    hints.map((hint) => hint.label),
    ["Device decodes in software and drops frames", "Device CPU busy"],
  );
  assert.equal(hints[0]!.detail, "15% of frames dropped");
});

test("unexplained waiting shows as buffering, paused players are quiet", () => {
  assert.deepEqual(codes(stream({ stalls: 1, stallMs: 3200 })), ["buffering"]);
  assert.deepEqual(codes(stream({ bufferMs: 500 })), ["buffer_low"]);
  assert.deepEqual(codes(stream({ paused: true, stalls: 1, bufferMs: 0 })), []);
});

test("missing or old device stats are called out", () => {
  assert.deepEqual(codes(stream(null)), ["no_device_stats"]);
  const old = { ...stream({}), telemetryAt: "2026-11-20T09:50:00Z" };
  assert.deepEqual(codes(old), ["no_device_stats"]);
});

test("server hints and bitrate formatting", () => {
  assert.deepEqual(serverHints(idleServer), []);
  assert.deepEqual(
    serverHints({ ...idleServer, cpu: 0.93, memoryUsed: 98, memoryTotal: 100 }).map(
      (hint) => hint.code,
    ),
    ["server_cpu_busy", "server_memory_full"],
  );
  assert.equal(formatBitrate(850_000), "850 kbit/s");
});
