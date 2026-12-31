import assert from "node:assert/strict";
import test from "node:test";
import {
  AmbientFlashTimer,
  ambientDelayParts,
  ambientDelayTotal,
  type AmbientStats,
} from "../packages/features/src/ambient-test.ts";

const stats: AmbientStats = {
  captured: 60,
  sent: 60,
  missed: 0,
  captureMs: 2,
  colorsMs: 1,
  latencyMs: 5,
  slowestMs: 9,
  history: [5],
  flash: null,
  strips: {},
};

test("the delay adds picture, colors, network and LEDs", () => {
  const parts = ambientDelayParts(
    stats,
    { roundTripMs: 6, refreshRate: 60, signal: 80, receiving: true },
    200,
  );
  assert.deepEqual(
    parts.map((part) => part.milliseconds),
    [4, 1, 3, 6],
  );
  assert.equal(ambientDelayTotal(parts), 14);
});

test("flashes are timed once and only against the matching change", () => {
  const timer = new AmbientFlashTimer();
  assert.equal(timer.read(null), null);
  timer.show(true, 1000);
  assert.equal(timer.read({ bright: false, seenAt: 1010, sentAt: 1012 }), null);
  assert.equal(timer.read({ bright: true, seenAt: 1018, sentAt: 1020 }), 20);
  timer.show(false, 2000);
  assert.equal(timer.read({ bright: true, seenAt: 1018, sentAt: 1020 }), 20);
  assert.equal(timer.read({ bright: false, seenAt: 2038, sentAt: 2040 }), 40);
});
