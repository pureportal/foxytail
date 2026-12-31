import assert from "node:assert/strict";
import test from "node:test";
import {
  ambientController,
  ambientFrame,
  ambientPanel,
  ambientSpots,
  ambientZones,
  frameLeds,
  frameSegments,
  isAmbientSide,
  panelSegments,
  proportionalFrame,
  type AmbientFrame,
} from "../packages/features/src/ambient-layout.ts";
import {
  parseAmbientSettings,
  type AmbientSegment,
} from "../packages/features/src/ambient-light.ts";
import {
  guideBack,
  guideRuns,
  guideStep,
  layoutRuns,
  startGuide,
  type AmbientGuide,
  type AmbientGuideStep,
} from "../packages/features/src/ambient-setup.ts";

const frame: AmbientFrame = {
  top: 4,
  right: 2,
  bottom: 4,
  left: 2,
  start: "bottom-left",
  lead: 0,
  clockwise: true,
  gap: 0,
  depth: 10,
};

function strip(ledCount: number, segments: AmbientSegment[]) {
  return { id: "a", name: "A", host: "h", ledCount, rgbw: false, segments };
}

function sides(segments: AmbientSegment[]) {
  return segments.map(({ area, start, count, reversed }) => [
    area.kind === "edge" && area.side,
    start,
    count,
    reversed,
  ]);
}

test("proportional frames cover every LED around a 16:9 screen", () => {
  const proportional = proportionalFrame(100);
  assert.equal(frameLeds(proportional), 100);
  assert.deepEqual([proportional.top, proportional.bottom], [32, 32]);
});

test("clockwise frames from the bottom left run up, across, down and back", () => {
  const segments = frameSegments(frame);
  assert.deepEqual(sides(segments), [
    ["left", 0, 2, true],
    ["top", 2, 4, false],
    ["right", 6, 2, false],
    ["bottom", 8, 4, true],
  ]);
  const zones = ambientZones(strip(12, segments));
  assert.deepEqual(zones.slice(0, 4), [0, 0.5, 0.1, 0.5]);
  assert.deepEqual(zones.slice(4, 8), [0, 0, 0.1, 0.5]);
  assert.deepEqual(zones.slice(8, 12), [0, 0, 0.25, 0.1]);
  assert.deepEqual(zones.slice(44, 48), [0, 0.9, 0.25, 0.1]);
});

test("counter-clockwise frames from the top left start down the left side", () => {
  const [first] = frameSegments({
    ...frame,
    start: "top-left",
    clockwise: false,
  });
  assert.equal(first?.area.kind === "edge" && first.area.side, "left");
  assert.equal(first?.reversed, false);
});

test("a strip that starts beside the stand leaves the stand dark", () => {
  const segments = frameSegments({
    ...frame,
    start: "bottom",
    lead: 2,
    gap: 20,
  });
  assert.deepEqual(sides(segments), [
    ["bottom", 0, 2, true],
    ["left", 2, 2, true],
    ["top", 4, 4, false],
    ["right", 8, 2, false],
    ["bottom", 10, 2, true],
  ]);
  const zones = ambientZones(strip(12, segments));
  assert.deepEqual(zones.slice(0, 4), [0.2, 0.9, 0.2, 0.1]);
  assert.deepEqual(zones.slice(44, 48), [0.6, 0.9, 0.2, 0.1]);
});

test("saved frames open again with the choices that made them", () => {
  for (const { id: start } of ambientSpots)
    for (const clockwise of [true, false])
      for (const gap of [0, 15]) {
        const chosen: AmbientFrame = {
          top: 31,
          right: 17,
          bottom: 28,
          left: 19,
          start,
          lead: isAmbientSide(start) ? 9 : 0,
          clockwise,
          gap,
          depth: 14,
        };
        assert.deepEqual(ambientFrame(frameSegments(chosen)), chosen);
      }
});

test("strips on three sides stay a frame", () => {
  const chosen = { ...frame, bottom: 0 };
  const opened = ambientFrame(frameSegments(chosen));
  assert.deepEqual(opened && frameSegments(opened), frameSegments(chosen));
});

test("layouts that are neither a frame nor a panel are not misread", () => {
  const [left, top] = frameSegments(frame);
  assert.equal(ambientFrame([left!, { ...top!, start: 5 }]), null);
  assert.equal(ambientFrame([]), null);
  assert.equal(ambientPanel(frameSegments(frame)), null);
});

test("zigzag panels alternate row direction and uncovered LEDs stay empty", () => {
  const panel = { columns: 2, rows: 2, zigzag: true, reversed: false };
  const segments = panelSegments(panel);
  assert.deepEqual(ambientPanel(segments), panel);
  const zones = ambientZones(strip(5, segments));
  assert.deepEqual(zones.slice(8, 12), [0.5, 0.5, 0.5, 0.5]);
  assert.deepEqual(zones.slice(16, 20), [0, 0, 0, 0]);
});

test("matrix controllers start as a panel", () => {
  const { segments } = ambientController("h", {
    name: "M",
    ledCount: 64,
    rgbw: false,
    matrix: { width: 16, height: 4 },
  });
  assert.deepEqual(ambientPanel(segments), {
    columns: 16,
    rows: 4,
    zigzag: false,
    reversed: false,
  });
});

function guided(start: AmbientGuide["start"], clockwise: boolean, marks: number[]) {
  let guide: AmbientGuide = { ...startGuide(120), start, clockwise };
  const corners: string[] = [];
  for (const mark of marks) {
    const step = guideStep(guide);
    assert.equal(step.kind, "corner");
    if (step.kind === "corner") corners.push(step.corner);
    guide = { ...guide, corners: [...guide.corners, mark] };
  }
  return { corners, step: guideStep(guide) };
}

test("the guide asks for each corner in the order the strip reaches it", () => {
  const { corners, step } = guided("bottom-left", true, [20, 60, 80]);
  assert.deepEqual(corners, ["top-left", "top-right", "bottom-right"]);
  assert.ok(step.kind === "check");
  const { left, top, right, bottom } = step.frame;
  assert.deepEqual([left, top, right, bottom], [20, 40, 20, 40]);
});

test("the guide joins both ends of a strip that starts along a side", () => {
  const { corners, step } = guided("bottom", false, [18, 38, 78, 98]);
  assert.deepEqual(corners, ["bottom-right", "top-right", "top-left", "bottom-left"]);
  assert.ok(step.kind === "check");
  assert.deepEqual([step.frame.bottom, step.frame.lead], [40, 18]);
});

test("the guide ends early when the strip does", () => {
  const { step } = guided("bottom-left", true, [30, 90, 120]);
  assert.ok(step.kind === "check");
  assert.equal(step.frame.bottom, 0);
});

test("the guide suggests the next corner from the sides already found", () => {
  const guide: AmbientGuide = {
    ...startGuide(200),
    start: "bottom-left",
    clockwise: true,
    corners: [18],
  };
  const step = guideStep(guide);
  assert.ok(step.kind === "corner");
  assert.equal(step.led, 50);
  assert.deepEqual(guideBack(guide).corners, []);
  assert.equal(guideBack(guideBack(guide)).clockwise, null);
});

test("the strip shows what each step asks about", () => {
  const paint = (step: AmbientGuideStep, time = 0) => guideRuns(100, step, 20)(time);
  assert.deepEqual(paint({ kind: "start" }), [[0, 3, 0xff0000]]);
  assert.deepEqual(paint({ kind: "corner", corner: "top-left", led: 18 }), [[19, 1, 0xffffff]]);
  assert.deepEqual(paint({ kind: "check", frame })[0], [0, 2, 0xffcc00]);
  const chase = [0, 400].map((time) => paint({ kind: "direction" }, time));
  assert.deepEqual(chase[0]![0], [0, 3, 0xff0000]);
  assert.ok(chase[1]![1]![0] > chase[0]![1]![0]);
});

test("a panel shows the side colors along its border", () => {
  const segments = panelSegments({
    columns: 3,
    rows: 3,
    zigzag: true,
    reversed: false,
  });
  assert.deepEqual(layoutRuns(segments), [
    [0, 1, 0xff3b30],
    [1, 1, 0xff3b30],
    [2, 1, 0xff3b30],
    [3, 1, 0x34c759],
    [5, 1, 0xffcc00],
    [6, 1, 0x2f7bff],
    [7, 1, 0x2f7bff],
    [8, 1, 0x2f7bff],
  ]);
});

test("stored settings are clamped and incomplete controllers dropped", () => {
  const settings = parseAmbientSettings(
    JSON.stringify({
      brightness: 400,
      delayMs: 9000,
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
  assert.equal(settings.delayMs, 500);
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
