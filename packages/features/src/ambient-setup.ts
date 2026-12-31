import {
  ambientCornerAfter,
  ambientSideColors,
  ambientSideOrder,
  frameSegments,
  isAmbientSide,
  proportionalFrame,
  type AmbientCorner,
  type AmbientFrame,
  type AmbientSpot,
} from "./ambient-layout.ts";
import type { AmbientGridArea, AmbientSegment, AmbientSide } from "./ambient-light.ts";

export type AmbientRun = [start: number, count: number, color: number];

export type AmbientGridSegment = AmbientSegment & { area: AmbientGridArea };

export type AmbientGuide = {
  ledCount: number;
  start: AmbientSpot | null;
  clockwise: boolean | null;
  corners: number[];
};

export type AmbientGuideStep =
  | { kind: "start" }
  | { kind: "direction" }
  | { kind: "corner"; corner: AmbientCorner; led: number }
  | { kind: "check"; frame: AmbientFrame };

const startColor = 0xff0000;
const cornerColor = 0xffffff;
const chaseColor = 0x2f7bff;
const chaseLength = 8;
const chaseReach = 0.3;
const sideLengths: Record<AmbientSide, number> = {
  top: 16,
  right: 9,
  bottom: 16,
  left: 9,
};
const clockwiseHeadings: Record<AmbientSide, string> = {
  top: "To the right",
  right: "Down",
  bottom: "To the left",
  left: "Up",
};
const counterClockwiseHeadings: Record<AmbientSide, string> = {
  top: "To the left",
  right: "Up",
  bottom: "To the right",
  left: "Down",
};

export function startGuide(ledCount: number): AmbientGuide {
  return { ledCount, start: null, clockwise: null, corners: [] };
}

function pathLengths(start: AmbientSpot, clockwise: boolean) {
  const lengths = ambientSideOrder(start, clockwise).map((side) => sideLengths[side]);
  return isAmbientSide(start) ? [lengths[0]! / 2, ...lengths.slice(1)] : lengths;
}

function nextCorner(guide: AmbientGuide, start: AmbientSpot, clockwise: boolean) {
  const { corners, ledCount } = guide;
  const lengths = pathLengths(start, clockwise);
  const reached = corners.at(-1) ?? 0;
  const walked = lengths.slice(0, corners.length).reduce((sum, length) => sum + length, 0);
  const density = walked && reached ? reached / walked : ledCount / 50;
  return Math.min(ledCount, reached + Math.round(density * lengths[corners.length]!));
}

function guidedFrame(guide: AmbientGuide, start: AmbientSpot, clockwise: boolean): AmbientFrame {
  const sides = ambientSideOrder(start, clockwise);
  const ends = [...guide.corners, guide.ledCount];
  const counts = { top: 0, right: 0, bottom: 0, left: 0 };
  ends.forEach((end, index) => {
    counts[sides[index % sides.length]!] += end - (ends[index - 1] ?? 0);
  });
  return {
    ...proportionalFrame(guide.ledCount),
    ...counts,
    start,
    lead: isAmbientSide(start) ? guide.corners[0]! : 0,
    clockwise,
  };
}

export function guideStep(guide: AmbientGuide): AmbientGuideStep {
  const { start, clockwise, corners, ledCount } = guide;
  if (start === null) return { kind: "start" };
  if (clockwise === null) return { kind: "direction" };
  const sides = ambientSideOrder(start, clockwise);
  const total = isAmbientSide(start) ? 4 : 3;
  if (corners.length < total && (corners.at(-1) ?? 0) < ledCount)
    return {
      kind: "corner",
      corner: ambientCornerAfter(sides[corners.length]!, clockwise),
      led: nextCorner(guide, start, clockwise),
    };
  return { kind: "check", frame: guidedFrame(guide, start, clockwise) };
}

export function guideQuestion(step: AmbientGuideStep) {
  switch (step.kind) {
    case "start":
      return "Where is the red light?";
    case "direction":
      return "Which way does the blue light move?";
    case "corner":
      return `Move the white light to the ${step.corner.replace("-", " ")} corner`;
    case "check":
      return "Do the colors match your strip?";
  }
}

export function guideBack(guide: AmbientGuide): AmbientGuide {
  if (guide.corners.length) return { ...guide, corners: guide.corners.slice(0, -1) };
  if (guide.clockwise !== null) return { ...guide, clockwise: null };
  return { ...guide, start: null };
}

function colorNumber(color: string) {
  return Number.parseInt(color.slice(1), 16);
}

export function ambientCellSide({ columns, rows }: AmbientGridArea, column: number, row: number) {
  if (row === 0) return "top";
  if (row === rows - 1) return "bottom";
  if (column === 0) return "left";
  return column === columns - 1 ? "right" : null;
}

export function ambientCell({ area, count, reversed }: AmbientGridSegment, led: number) {
  const index = reversed ? count - 1 - led : led;
  const row = Math.floor(index / area.columns);
  const across = index % area.columns;
  return {
    row,
    column: area.serpentine && row % 2 === 1 ? area.columns - 1 - across : across,
  };
}

export function layoutRuns(segments: AmbientSegment[]): AmbientRun[] {
  return segments.flatMap((segment): AmbientRun[] => {
    const { start, count, area } = segment;
    if (area.kind === "edge") return [[start, count, colorNumber(ambientSideColors[area.side])]];
    return Array.from({ length: count }, (_, led): AmbientRun[] => {
      const { column, row } = ambientCell({ ...segment, area }, led);
      const side = ambientCellSide(area, column, row);
      return side ? [[start + led, 1, colorNumber(ambientSideColors[side])]] : [];
    }).flat();
  });
}

function chaseRuns(ledCount: number, time: number): AmbientRun[] {
  const reach = Math.max(chaseLength, Math.round(ledCount * chaseReach));
  const head = Math.floor(time / 40) % reach;
  return [
    [0, 3, startColor],
    [Math.max(3, head), chaseLength, chaseColor],
  ];
}

export function guideRuns(
  ledCount: number,
  step: AmbientGuideStep,
  led: number,
): (time: number) => AmbientRun[] {
  switch (step.kind) {
    case "start":
      return () => [[0, 3, startColor]];
    case "direction":
      return (time) => chaseRuns(ledCount, time);
    case "corner":
      return () => [[Math.max(0, led - 1), 1, cornerColor]];
    case "check":
      return () => layoutRuns(frameSegments(step.frame));
  }
}

export function ambientHeading(start: AmbientSpot, clockwise: boolean) {
  const side = ambientSideOrder(start, clockwise)[0]!;
  return (clockwise ? clockwiseHeadings : counterClockwiseHeadings)[side];
}
