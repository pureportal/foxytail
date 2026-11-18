import assert from "node:assert/strict";
import test from "node:test";
import {
  ambientZones,
  defaultSegments,
  frameSegments,
  proportionalFrame,
} from "../packages/features/src/ambient-layout.ts";
import { parseAmbientSettings } from "../packages/features/src/ambient-light.ts";

test("proportional frames cover every LED around a 16:9 screen", () => {
  const frame = proportionalFrame(100);
  assert.equal(frame.top + frame.right + frame.bottom + frame.left, 100);
  assert.deepEqual([frame.top, frame.bottom], [32, 32]);
});

test("clockwise frames from the bottom left run up, across, down and back", () => {
  const segments = frameSegments({
    top: 4,
    right: 2,
    bottom: 4,
    left: 2,
    corner: "bottom-left",
    clockwise: true,
    depth: 10,
  });
  assert.deepEqual(
    segments.map((segment) => [
      segment.area.kind === "edge" && segment.area.side,
      segment.start,
      segment.reversed,
    ]),
    [
      ["left", 0, true],
      ["top", 2, false],
      ["right", 6, false],
      ["bottom", 8, true],
    ],
  );
  const zones = ambientZones({
    id: "a",
    name: "A",
    host: "h",
    ledCount: 12,
    rgbw: false,
    segments,
  });
  assert.deepEqual(zones.slice(0, 4), [0, 0.5, 0.1, 0.5]);
  assert.deepEqual(zones.slice(4, 8), [0, 0, 0.1, 0.5]);
  assert.deepEqual(zones.slice(8, 12), [0, 0, 0.25, 0.1]);
  assert.deepEqual(zones.slice(44, 48), [0, 0.9, 0.25, 0.1]);
});

test("counter-clockwise frames from the top left start down the left side", () => {
  const [first] = frameSegments({
    top: 1,
    right: 1,
    bottom: 1,
    left: 1,
    corner: "top-left",
    clockwise: false,
    depth: 10,
  });
  assert.equal(first?.area.kind === "edge" && first.area.side, "left");
  assert.equal(first?.reversed, false);
});

test("serpentine grids alternate row direction and uncovered LEDs stay empty", () => {
  const zones = ambientZones({
    id: "a",
    name: "A",
    host: "h",
    ledCount: 5,
    rgbw: true,
    segments: [
      {
        start: 0,
        count: 4,
        reversed: false,
        area: {
          kind: "grid",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          columns: 2,
          rows: 2,
          serpentine: true,
        },
      },
    ],
  });
  assert.deepEqual(zones.slice(8, 12), [0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(zones.slice(16, 20), [0, 0, 0, 0]);
});

test("matrix controllers default to a full screen grid", () => {
  const [segment] = defaultSegments({
    name: "M",
    ledCount: 64,
    rgbw: false,
    matrix: { width: 16, height: 4 },
  });
  assert.equal(segment?.count, 64);
  assert.equal(segment?.area.kind, "grid");
});

test("stored settings are clamped and incomplete controllers dropped", () => {
  const settings = parseAmbientSettings(
    JSON.stringify({
      brightness: 400,
      mode: "screen",
      controllers: [
        {
          id: "a",
          host: "10.0.0.2",
          ledCount: 30,
          segments: [
            { start: 0, count: 30, area: { kind: "edge", side: "left", from: 80, to: 20 } },
          ],
        },
        { id: "b" },
      ],
    }),
  );
  assert.equal(settings.brightness, 100);
  assert.equal(settings.mode, "screen");
  assert.equal(settings.controllers.length, 1);
  assert.deepEqual(settings.controllers[0]?.segments[0]?.area, {
    kind: "edge",
    side: "left",
    from: 80,
    to: 81,
    depth: 12,
  });
});
