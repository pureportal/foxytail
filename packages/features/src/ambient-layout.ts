import type {
  AmbientController,
  AmbientSegment,
  AmbientSettings,
  AmbientSide,
  WledInfo,
} from "./ambient-light.ts";

export type AmbientCorner = "top-left" | "top-right" | "bottom-right" | "bottom-left";

export type AmbientFrame = {
  top: number;
  right: number;
  bottom: number;
  left: number;
  corner: AmbientCorner;
  clockwise: boolean;
  depth: number;
};

export const ambientCorners: { id: AmbientCorner; label: string }[] = [
  { id: "top-left", label: "Top left" },
  { id: "top-right", label: "Top right" },
  { id: "bottom-right", label: "Bottom right" },
  { id: "bottom-left", label: "Bottom left" },
];

const clockwiseSides: AmbientSide[] = ["top", "right", "bottom", "left"];
const clockwiseStart: Record<AmbientCorner, number> = {
  "top-left": 0,
  "top-right": 1,
  "bottom-right": 2,
  "bottom-left": 3,
};
const counterClockwiseStart: Record<AmbientCorner, number> = {
  "top-left": 0,
  "bottom-left": 1,
  "bottom-right": 2,
  "top-right": 3,
};

export function proportionalFrame(ledCount: number): AmbientFrame {
  const horizontal = Math.round((ledCount * 16) / 50);
  const left = Math.floor((ledCount - horizontal * 2) / 2);
  return {
    top: horizontal,
    right: ledCount - horizontal * 2 - left,
    bottom: horizontal,
    left,
    corner: "bottom-left",
    clockwise: true,
    depth: 12,
  };
}

export function frameSegments(frame: AmbientFrame): AmbientSegment[] {
  const sides = frame.clockwise ? clockwiseSides : [...clockwiseSides].reverse();
  const first = (frame.clockwise ? clockwiseStart : counterClockwiseStart)[frame.corner];
  const segments: AmbientSegment[] = [];
  let start = 0;
  for (let step = 0; step < sides.length; step++) {
    const side = sides[(first + step) % sides.length]!;
    const count = Math.max(0, Math.round(frame[side]));
    if (!count) continue;
    const forward = side === "top" || side === "right";
    segments.push({
      start,
      count,
      reversed: frame.clockwise !== forward,
      area: { kind: "edge", side, from: 0, to: 100, depth: frame.depth },
    });
    start += count;
  }
  return segments;
}

export function defaultSegments(info: WledInfo): AmbientSegment[] {
  if (info.matrix)
    return [
      {
        start: 0,
        count: info.matrix.width * info.matrix.height,
        reversed: false,
        area: {
          kind: "grid",
          x: 0,
          y: 0,
          width: 100,
          height: 100,
          columns: info.matrix.width,
          rows: info.matrix.height,
          serpentine: false,
        },
      },
    ];
  return frameSegments(proportionalFrame(info.ledCount));
}

function segmentZones(segment: AmbientSegment): [number, number, number, number][] {
  const area = segment.area;
  const zones: [number, number, number, number][] = [];
  for (let led = 0; led < segment.count; led++) {
    const index = segment.reversed ? segment.count - 1 - led : led;
    if (area.kind === "grid") {
      const row = Math.floor(index / area.columns);
      const column =
        area.serpentine && row % 2 === 1
          ? area.columns - 1 - (index % area.columns)
          : index % area.columns;
      const width = area.width / area.columns;
      const height = area.height / area.rows;
      zones.push([area.x + column * width, area.y + row * height, width, height]);
      continue;
    }
    const length = (area.to - area.from) / segment.count;
    const along = area.from + index * length;
    if (area.side === "top") zones.push([along, 0, length, area.depth]);
    else if (area.side === "bottom") zones.push([along, 100 - area.depth, length, area.depth]);
    else if (area.side === "left") zones.push([0, along, area.depth, length]);
    else zones.push([100 - area.depth, along, area.depth, length]);
  }
  return zones;
}

export function ambientZones(controller: AmbientController): number[] {
  const zones = Array.from({ length: controller.ledCount * 4 }, () => 0);
  for (const segment of controller.segments)
    segmentZones(segment).forEach((zone, led) => {
      const index = segment.start + led;
      if (index >= controller.ledCount) return;
      zone.forEach((value, offset) => {
        zones[index * 4 + offset] = Math.round(Math.min(100, Math.max(0, value)) * 100) / 10000;
      });
    });
  return zones;
}

export function ambientZoneMap(settings: AmbientSettings): Record<string, number[]> {
  return Object.fromEntries(
    settings.controllers.map((controller) => [controller.id, ambientZones(controller)]),
  );
}

export function ambientController(host: string, info: WledInfo): AmbientController {
  return {
    id: host,
    name: info.name || host,
    host,
    ledCount: info.ledCount,
    rgbw: info.rgbw,
    segments: defaultSegments(info),
  };
}

export function nextSegmentStart(controller: AmbientController) {
  return controller.segments.reduce(
    (end, segment) => Math.max(end, segment.start + segment.count),
    0,
  );
}

export function newSegment(controller: AmbientController): AmbientSegment {
  const start = Math.min(nextSegmentStart(controller), controller.ledCount - 1);
  return {
    start,
    count: Math.max(1, controller.ledCount - start),
    reversed: false,
    area: { kind: "edge", side: "top", from: 0, to: 100, depth: 12 },
  };
}

export function segmentOverflows(controller: AmbientController, segment: AmbientSegment) {
  return segment.start + segment.count > controller.ledCount;
}

export function placeSegment(
  segment: AmbientSegment,
  placement: AmbientSide | "grid",
): AmbientSegment {
  if (placement === "grid")
    return segment.area.kind === "grid"
      ? segment
      : {
          ...segment,
          area: {
            kind: "grid",
            x: 0,
            y: 0,
            width: 100,
            height: 100,
            columns: segment.count,
            rows: 1,
            serpentine: false,
          },
        };
  return {
    ...segment,
    area:
      segment.area.kind === "edge"
        ? { ...segment.area, side: placement }
        : { kind: "edge", side: placement, from: 0, to: 100, depth: 12 },
  };
}

export function segmentBounds(segment: AmbientSegment): [number, number, number, number] {
  const area = segment.area;
  if (area.kind === "grid") return [area.x, area.y, area.width, area.height];
  const length = area.to - area.from;
  if (area.side === "top") return [area.from, 0, length, area.depth];
  if (area.side === "bottom") return [area.from, 100 - area.depth, length, area.depth];
  if (area.side === "left") return [0, area.from, area.depth, length];
  return [100 - area.depth, area.from, area.depth, length];
}
