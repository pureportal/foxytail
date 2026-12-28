import assert from "node:assert/strict";
import test from "node:test";
import type { Segment } from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";
import {
  loadEpisodeSegments,
  saveEpisodeSegments,
  segmentCorrection,
  segmentTimes,
} from "../packages/features/src/segment-correction.ts";

const segments: Segment[] = [
  { kind: "recap", start: 0, end: 20 },
  { kind: "intro", start: 65, end: 155 },
] as Segment[];

test("intro and credits times are shown as entered and saved as seconds", () => {
  const times = segmentTimes(segments);
  assert.equal(times.creditsStart, "");
  assert.deepEqual(segmentCorrection(times), { intro: { start: 65, end: 155 }, credits: null });
  assert.deepEqual(
    segmentCorrection({
      introStart: "",
      introEnd: " ",
      creditsStart: "00:40:10",
      creditsEnd: "00:41:30",
    }),
    { intro: null, credits: { start: 2410, end: 2490 } },
  );
});

test("incomplete, unreadable and reversed times are refused", () => {
  const empty = { introStart: "", introEnd: "", creditsStart: "", creditsEnd: "" };
  assert.throws(() => segmentCorrection({ ...empty, introStart: "00:01:00" }), /00:01:30/);
  assert.throws(
    () => segmentCorrection({ ...empty, introStart: "soon", introEnd: "00:01:00" }),
    /00:01:30/,
  );
  assert.throws(
    () => segmentCorrection({ ...empty, creditsStart: "00:02:00", creditsEnd: "00:01:00" }),
    /before the end/,
  );
});

test("a correction is stored for the file it was loaded from", async () => {
  const requests: [string, string, unknown][] = [];
  const api = new Api("https://media.example", "token", async (input, init) => {
    const { pathname } = new URL(String(input));
    requests.push([
      init?.method ?? "GET",
      pathname,
      init?.body ? JSON.parse(String(init.body)) : null,
    ]);
    return Response.json(
      init?.method === "PUT"
        ? JSON.parse(String(init.body))
        : { files: [{ fileId: "file", segmentsCorrected: true, segments }] },
    );
  });
  const loaded = await loadEpisodeSegments(api, "item");
  assert.equal(loaded.corrected, true);
  await saveEpisodeSegments(api, loaded.fileId, loaded.times);
  assert.deepEqual(requests.at(-1), [
    "PUT",
    "/api/v1/media-files/file/segments",
    { intro: { start: 65, end: 155 }, credits: null },
  ]);
});
