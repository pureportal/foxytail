import assert from "node:assert/strict";
import { test } from "node:test";
import type { ActiveStream, ClientTelemetry, ServerLoad } from "@foxytail/contracts";
import {
  formatBitrate,
  serverHints,
  streamHints,
} from "../packages/features/src/playback-activity.ts";

const now = Date.parse("2026-11-20T10:00:00Z");
const idleServer: ServerLoad = { cpu: 0.2, cores: 8, load: 1, memory_used: 1, memory_total: 10 };

function stream(
  telemetry: Partial<ClientTelemetry> | null,
  encoding: ActiveStream["encoding"] = null,
): ActiveStream {
  return {
    record: {
      id: "record",
      title: "Arrival",
      kind: "movie",
      device_name: "Living room",
      viewers: ["Alex"],
      mode: "video-transcode",
      started_at: "2026-11-20T09:30:00Z",
      updated_at: "2026-11-20T09:59:55Z",
      live: true,
      start_position: 0,
      position: 1800,
      duration: 7000,
      completed: false,
      stalls: 0,
      stall_seconds: 0,
      frames: 0,
      dropped_frames: 0,
    },
    output: {
      delivery: "hls-fmp4",
      reason_codes: [],
      video_codec: "h264",
      audio_codec: "aac",
      width: 1920,
      height: 1080,
      video_bitrate: 8_000_000,
    },
    encoding,
    telemetry: telemetry && {
      paused: false,
      stalls: 0,
      stall_seconds: 0,
      frames: 250,
      dropped_frames: 0,
      ...telemetry,
    },
    telemetry_at: telemetry ? "2026-11-20T09:59:55Z" : null,
  };
}

const codes = (value: ActiveStream, server = idleServer) =>
  streamHints(value, server, now).map((hint) => hint.code);

test("a healthy stream has no hints", () => {
  assert.deepEqual(
    codes(stream({ bandwidth: 40_000_000, bitrate: 8_000_000, buffer_seconds: 20 })),
    [],
  );
});

test("slow conversion blames the server and names the CPU when it is busy", () => {
  const slow = stream(
    { stalls: 2, stall_seconds: 4 },
    {
      state: "building",
      speed: 0.7,
      fps: 17,
      encoded_until: 1802,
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
  const ahead = stream({}, { state: "building", speed: 0.7, fps: 17, encoded_until: 2400 });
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
    stream({ frames: 200, dropped_frames: 30, decoder: "software", cpu: 0.95 }),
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
  assert.deepEqual(codes(stream({ stalls: 1, stall_seconds: 3.2 })), ["buffering"]);
  assert.deepEqual(codes(stream({ buffer_seconds: 0.5 })), ["buffer_low"]);
  assert.deepEqual(codes(stream({ paused: true, stalls: 1, buffer_seconds: 0 })), []);
});

test("missing or old device stats are called out", () => {
  assert.deepEqual(codes(stream(null)), ["no_device_stats"]);
  const old = { ...stream({}), telemetry_at: "2026-11-20T09:50:00Z" };
  assert.deepEqual(codes(old), ["no_device_stats"]);
});

test("server hints and bitrate formatting", () => {
  assert.deepEqual(serverHints(idleServer), []);
  assert.deepEqual(
    serverHints({ ...idleServer, cpu: 0.93, memory_used: 98, memory_total: 100 }).map(
      (hint) => hint.code,
    ),
    ["server_cpu_busy", "server_memory_full"],
  );
  assert.equal(formatBitrate(850_000), "850 kbit/s");
});
