import assert from "node:assert/strict";
import test from "node:test";
import { WatchingCheck } from "../packages/features/src/watching-check.ts";

function viewer() {
  let minutes = 0;
  const check = new WatchingCheck(() => minutes * 60_000);
  const watch = (length: number) => {
    minutes += length;
    return check.episodeEnded();
  };
  return { check, watch };
}

test("several long episodes without input need an answer", () => {
  const { check, watch } = viewer();
  assert.deepEqual([watch(50), watch(50), watch(50)], [false, false, true]);
  check.attended();
  assert.equal(watch(50), false);
});

test("short episodes keep playing until enough time has passed", () => {
  const { watch } = viewer();
  assert.deepEqual([watch(24), watch(24), watch(24), watch(24)], [false, false, false, true]);
});

test("input starts the count again", () => {
  const { check, watch } = viewer();
  watch(50);
  watch(50);
  check.attended();
  assert.deepEqual([watch(50), watch(50), watch(50)], [false, false, true]);
});
