import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { LyricsView, activeLyrics } from "../packages/features/src/lyrics.ts";
import type { Lyrics } from "../packages/contracts/src/index.ts";

const source = { session_id: "session", file_id: "file", source_fingerprint: "a".repeat(64) };
const lyrics: Lyrics = {
  file_id: source.file_id,
  source_fingerprint: source.source_fingerprint,
  fingerprint: "b".repeat(64),
  timed: true,
  lines: [
    { start_ms: 0, text: "Opening" },
    { start_ms: 1000, text: "Verse" },
    { start_ms: 1000, text: "Translation" },
    { start_ms: 2500, text: "" },
    { start_ms: 4000, text: "Ending" },
  ],
};
const response = (value: unknown, status = 200) => ({
  ok: status === 200,
  status,
  json: async () => value,
});

test("lyric highlights include simultaneous translations, blanks and seeks", () => {
  assert.deepEqual(activeLyrics(lyrics, 0), [0]);
  assert.deepEqual(activeLyrics(lyrics, 1.5), [1, 2]);
  assert.deepEqual(activeLyrics(lyrics, 2.5), [3]);
  assert.deepEqual(activeLyrics(lyrics, 5), [4]);
  assert.deepEqual(activeLyrics(lyrics, 0.5), [0]);
  assert.deepEqual(activeLyrics(lyrics, NaN), []);
  assert.deepEqual(activeLyrics({ ...lyrics, timed: false }, 5), []);
  assert.deepEqual(activeLyrics({ ...lyrics, lines: [{ start_ms: 1000, text: "Later" }] }, 0), []);
});

test("lyric reads follow the active source and clear obsolete data and failures", async () => {
  const pending = new Map<
    string,
    { resolve: (value: ReturnType<typeof response>) => void; reject: (error: Error) => void }
  >();
  const api = new Api(
    "https://media.example",
    "token",
    async (path) =>
      new Promise((resolve, reject) => {
        pending.set(new URL(path).pathname.split("/")[5], { resolve, reject });
      }),
  );
  const model = new LyricsView(api);
  await model.select(source);
  const old = model.show();
  model.clear();
  await model.select({ ...source, session_id: "new" });
  const current = model.show();
  pending.get("new")!.resolve(response(lyrics));
  await current;
  pending.get("session")!.reject(new Error("Obsolete response"));
  await old;
  assert.equal(model.getSnapshot().lyrics, lyrics);
  assert.equal(model.getSnapshot().error, null);
  const later = model.show();
  model.hide();
  pending.get("new")!.resolve(response(lyrics));
  await later;
  assert.equal(model.getSnapshot().visible, false);
  assert.equal(model.getSnapshot().lyrics, null);
});

test("lyric visibility survives track transitions while the previous source is discarded", async () => {
  const paths: string[] = [];
  const api = new Api("https://media.example", "token", async (path) => {
    paths.push(path);
    return response(lyrics);
  });
  const model = new LyricsView(api);
  await model.select(source);
  await model.show();
  model.detach();
  assert.equal(model.getSnapshot().visible, true);
  assert.equal(model.getSnapshot().loaded, false);
  assert.equal(model.getSnapshot().lyrics, null);
  await model.select({ ...source, session_id: "next" });
  assert.equal(paths.length, 2);
  assert.ok(paths[1].includes("/next/lyrics"));
  assert.equal(model.getSnapshot().loaded, true);
  model.clear();
  assert.equal(model.getSnapshot().visible, false);
});

test("invalid sources and cue order fail visibly, and missing lyrics differ from errors", async () => {
  let value: unknown = { ...lyrics, file_id: "wrong" };
  let status = 200;
  const model = new LyricsView(
    new Api("https://media.example", "token", async () => response(value, status)),
  );
  await model.select(source);
  await model.show();
  assert.match(model.getSnapshot().error!, /could not be loaded/);
  assert.equal(model.getSnapshot().lyrics, null);
  value = {
    ...lyrics,
    lines: [
      { start_ms: 10, text: "A" },
      { start_ms: 0, text: "B" },
    ],
  };
  await model.show();
  assert.equal(model.getSnapshot().loaded, false);
  value = { error: "invalid_lyrics" };
  status = 422;
  await model.show();
  assert.match(model.getSnapshot().error!, /UTF-8/);
  value = null;
  status = 200;
  await model.show();
  assert.equal(model.getSnapshot().error, null);
  assert.equal(model.getSnapshot().loaded, true);
  assert.equal(model.getSnapshot().lyrics, null);
});
