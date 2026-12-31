import assert from "node:assert/strict";
import test from "node:test";
import {
  playbackSnapshot,
  videoSnapshot,
  nativePlaybackId,
  musicFailure,
  musicPlaybackSnapshot,
} from "../apps/android/src/playbackSnapshot.ts";

const snapshot = {
  session_id: "session",
  position: 12.5,
  duration: null,
  buffered_position: 20,
  state: "buffering",
  playing: false,
  error_code: null,
};

test("native music telemetry binds lyric file identity without transporting a queue", () => {
  const id = "0c0b5e7a-0198-4e3a-9390-c1249cb9d1cb";
  const value = {
    active: true,
    playback_id: id,
    item_id: id,
    file_id: id,
    source_fingerprint: "a".repeat(64),
    sleep_minutes: 0,
    sleep_remaining_ms: 0,
    playback: { ...snapshot, session_id: id },
  };
  assert.equal(musicPlaybackSnapshot(JSON.stringify(value))?.source.file_id, id);
  assert.equal(musicPlaybackSnapshot(JSON.stringify(value))?.source.item_id, id);
  assert.throws(() => musicPlaybackSnapshot(JSON.stringify({ ...value, item_id: "track" })));
  assert.throws(() =>
    musicPlaybackSnapshot(JSON.stringify({ ...value, source_fingerprint: "wrong" })),
  );
  assert.throws(() =>
    musicPlaybackSnapshot(
      JSON.stringify({ ...value, playback: { ...value.playback, position: NaN } }),
    ),
  );
  assert.equal(musicPlaybackSnapshot(JSON.stringify({ active: false })), null);
  assert.equal(musicFailure(JSON.stringify({ active: false })), null);
  assert.equal(musicFailure(JSON.stringify({ ...value, error_code: "queue_changed" })), null);
  assert.deepEqual(
    musicFailure(JSON.stringify({ active: false, playback_id: id, error_code: "queue_changed" })),
    { id, code: "queue_changed" },
  );
  const timed = { ...value, sleep_minutes: 30, sleep_remaining_ms: 42000 };
  assert.deepEqual(musicPlaybackSnapshot(JSON.stringify(timed))?.sleep, {
    minutes: 30,
    remaining_ms: 42000,
  });
  for (const patch of [
    { sleep_minutes: null },
    { sleep_minutes: 181 },
    { sleep_minutes: 1.5 },
    { sleep_remaining_ms: -1 },
    { sleep_remaining_ms: 1800001 },
    { sleep_minutes: 0 },
    { sleep_remaining_ms: 0 },
  ])
    assert.throws(() => musicPlaybackSnapshot(JSON.stringify({ ...timed, ...patch })));
});

test("native progress preserves unknown duration and rejects snapshots from a replaced session", () => {
  assert.deepEqual(playbackSnapshot(JSON.stringify(snapshot), "session"), snapshot);
  assert.throws(
    () => playbackSnapshot(JSON.stringify(snapshot), "replaced"),
    /Playback session changed/,
  );
  for (const patch of [
    { position: "12" },
    { position: -1 },
    { duration: -1 },
    { duration: "unknown" },
    { buffered_position: null },
    { state: "made-up" },
    { playing: 1 },
    { error_code: "https://media.example?ticket=secret" },
  ]) {
    assert.throws(
      () => playbackSnapshot(JSON.stringify({ ...snapshot, ...patch }), "session"),
      /Playback state is unavailable/,
    );
  }
  assert.throws(() => playbackSnapshot("null", "session"), /Playback state is unavailable/);
});

test("video controls use a native playback identity that remains separate from retired server sessions", () => {
  const id = "af10c167-284e-49c3-9fda-b02f1c8fb36a";
  const session = "bf10c167-284e-49c3-9fda-b02f1c8fb36a";
  const value = { ...snapshot, active: true, playback_id: id, session_id: session, busy: false };
  assert.deepEqual(videoSnapshot(JSON.stringify(value)), {
    id,
    busy: false,
    playback: { ...snapshot, session_id: session },
  });
  assert.deepEqual(
    playbackSnapshot(
      JSON.stringify({
        ...snapshot,
        media_url: "https://media.example?ticket=secret",
        title: "Private",
      }),
      "session",
    ),
    snapshot,
  );
  assert.equal(videoSnapshot('{"active":false}'), null);
  for (const patch of [
    { active: "true" },
    { busy: 1 },
    { playback_id: "secret-url" },
    { session_id: "other" },
    { duration: -1 },
  ]) {
    assert.throws(
      () => videoSnapshot(JSON.stringify({ ...value, ...patch })),
      /Playback state is unavailable/,
    );
  }
  for (const invalid of [null, true, "https://media.example?ticket=secret", id.toUpperCase()])
    assert.throws(() => nativePlaybackId(invalid), /Playback state is unavailable/);
});
