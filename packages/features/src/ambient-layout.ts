import type {
  AmbientController,
  AmbientEdgeArea,
  AmbientSegment,
  AmbientSettings,
  AmbientSide,
  WledInfo,
} from "./ambient-light.ts";

export type AmbientCorner = "top-left" | "top-right" | "bottom-right" | "bottom-left";
export type AmbientSpot = AmbientCorner | AmbientSide;

export type AmbientFrame = Record<AmbientSide, number> & {
  start: AmbientSpot;
  lead: number;
  clockwise: boolean;
  gap: number;
  depth: number;
};

export type AmbientPanel = {
  columns: number;
  rows: number;
  zigzag: boolean;
  reversed: boolean;
};

export const ambientSpots: { id: AmbientSpot; label: string }[] = [
  { id: "top-left", label: "Top left" },
  { id: "top", label: "Top middle" },
  { id: "top-right", label: "Top right" },
  { id: "right", label: "Right middle" },
  { id: "bottom-right", label: "Bottom right" },
  { id: "bottom", label: "Bottom middle" },
  { id: "bottom-left", label: "Bottom left" },
  { id: "left", label: "Left middle" },
];

export const ambientSideColors: Record<AmbientSide, string> = {
  top: "#ff3b30",
  right: "#34c759",
  bottom: "#2f7bff",
  left: "#ffcc00",
};

export const ambientGapLimit = 80;
export const ambientDepthLimit = 50;

const defaultDepth = 12;
const clockwiseSides: AmbientSide[] = ["top", "right", "bottom", "left"];
const clockwiseCorners: Record<AmbientSide, [AmbientCorner, AmbientCorner]> = {
  top: ["top-left", "top-right"],
  right: ["top-right", "bottom-right"],
  bottom: ["bottom-right", "bottom-left"],
  left: ["bottom-left", "top-left"],
};

type Stretch = { side: AmbientSide; count: number; from: number; to: number };

export function isAmbientSide(spot: AmbientSpot): spot is AmbientSide {
  return clockwiseSides.some((side) => side === spot);
}

export function ambientSideOrder(start: AmbientSpot, clockwise: boolean): AmbientSide[] {
  const sides = clockwise ? clockwiseSides : [...clockwiseSides].reverse();
  const first = isAmbientSide(start)
    ? sides.indexOf(start)
    : sides.findIndex((side) => clockwiseCorners[side][clockwise ? 0 : 1] === start);
  return sides.map((_, step) => sides[(first + step) % sides.length]!);
}

export function ambientCornerAfter(side: AmbientSide, clockwise: boolean): AmbientCorner {
  return clockwiseCorners[side][clockwise ? 1 : 0];
}

export function proportionalFrame(ledCount: number): AmbientFrame {
  const horizontal = Math.round((ledCount * 16) / 50);
  const left = Math.floor((ledCount - horizontal * 2) / 2);
  return {
    top: horizontal,
    right: ledCount - horizontal * 2 - left,
    bottom: horizontal,
    left,
    start: "bottom-left",
    lead: 0,
    clockwise: true,
    gap: 0,
    depth: defaultDepth,
  };
}

function stretches(frame: AmbientFrame): Stretch[] {
  const [first, ...rest] = ambientSideOrder(frame.start, frame.clockwise);
  const split = (side: AmbientSide, before: number, after: number, gap: number) => {
    const covered = 100 - gap;
    const reach = Math.round((covered * before) / Math.max(1, before + after));
    return [
      { side, count: before, from: 0, to: reach },
      { side, count: after, from: 100 - covered + reach, to: 100 },
    ] as const;
  };
  const whole = (side: AmbientSide): Stretch[] => {
    const count = frame[side];
    if (side !== "bottom" || !frame.gap) return [{ side, count, from: 0, to: 100 }];
    return [...split(side, Math.ceil(count / 2), Math.floor(count / 2), frame.gap)];
  };
  if (!isAmbientSide(frame.start)) return [first!, ...rest].flatMap(whole);
  const lead = Math.min(frame.lead, frame[frame.start]);
  const gap = frame.start === "bottom" ? frame.gap : 0;
  const [arriving, leaving] = split(frame.start, frame[frame.start] - lead, lead, gap);
  return [leaving, ...rest.flatMap(whole), arriving];
}

export function frameSegments(frame: AmbientFrame): AmbientSegment[] {
  let start = 0;
  return stretches(frame).flatMap(({ side, count, from, to }) => {
    if (count <= 0 || to <= from) return [];
    const forward = (side === "top" || side === "right") === frame.clockwise;
    const segment: AmbientSegment = {
      start,
      count,
      reversed: !forward,
      area: {
        kind: "edge",
        side,
        from: forward ? from : 100 - to,
        to: forward ? to : 100 - from,
        depth: frame.depth,
      },
    };
    start += count;
    return [segment];
  });
}

function sameSegments(left: AmbientSegment[], right: AmbientSegment[]) {
  return (
    left.length === right.length &&
    left.every((segment, index) => {
      const other = right[index]!;
      const area = segment.area as AmbientEdgeArea;
      const otherArea = other.area as AmbientEdgeArea;
      return (
        segment.start === other.start &&
        segment.count === other.count &&
        segment.reversed === other.reversed &&
        area.side === otherArea.side &&
        area.from === otherArea.from &&
        area.to === otherArea.to &&
        area.depth === otherArea.depth
      );
    })
  );
}

export function ambientFrame(segments: AmbientSegment[]): AmbientFrame | null {
  const areas = segments.flatMap(({ area }) => (area.kind === "edge" ? [area] : []));
  if (!areas.length || areas.length !== segments.length) return null;
  const counts = { top: 0, right: 0, bottom: 0, left: 0 };
  segments.forEach((segment, index) => {
    counts[areas[index]!.side] += segment.count;
  });
  const bottoms = areas.filter((area) => area.side === "bottom");
  const gap =
    bottoms.length === 2
      ? Math.max(...bottoms.map((area) => area.from)) - Math.min(...bottoms.map((area) => area.to))
      : 0;
  const spots = [...clockwiseSides.map((side) => clockwiseCorners[side][0]), ...clockwiseSides];
  for (const start of spots)
    for (const clockwise of [true, false]) {
      const frame: AmbientFrame = {
        ...counts,
        start,
        lead: isAmbientSide(start) ? segments[0]!.count : 0,
        clockwise,
        gap: Math.max(0, gap),
        depth: areas[0]!.depth,
      };
      if (sameSegments(frameSegments(frame), segments)) return frame;
    }
  return null;
}

export function ledMismatch(ledCount: number, frame: AmbientFrame) {
  const unused = ledCount - frameLeds(frame);
  if (unused === 0) return null;
  const count = Math.abs(unused);
  const leds = count === 1 ? "1 LED" : `${count} LEDs`;
  return unused > 0 ? `${leds} unused` : `${leds} too many`;
}

export function defaultPanel(ledCount: number): AmbientPanel {
  const rows = Math.max(1, Math.round(Math.sqrt((ledCount * 9) / 16)));
  return {
    columns: Math.max(1, Math.floor(ledCount / rows)),
    rows,
    zigzag: false,
    reversed: false,
  };
}

export function panelSegments(panel: AmbientPanel): AmbientSegment[] {
  return [
    {
      start: 0,
      count: panel.columns * panel.rows,
      reversed: panel.reversed,
      area: {
        kind: "grid",
        x: 0,
        y: 0,
        width: 100,
        height: 100,
        columns: panel.columns,
        rows: panel.rows,
        serpentine: panel.zigzag,
      },
    },
  ];
}

export function ambientPanel(segments: AmbientSegment[]): AmbientPanel | null {
  const [segment] = segments;
  if (segments.length !== 1 || segment?.area.kind !== "grid") return null;
  const { columns, rows, serpentine } = segment.area;
  return { columns, rows, zigzag: serpentine, reversed: segment.reversed };
}

function segmentZones(segment: AmbientSegment): [number, number, number, number][] {
  const area = segment.area;
  return Array.from({ length: segment.count }, (_, led) => {
    const index = segment.reversed ? segment.count - 1 - led : led;
    if (area.kind === "grid") {
      const row = Math.floor(index / area.columns);
      const column =
        area.serpentine && row % 2 === 1
          ? area.columns - 1 - (index % area.columns)
          : index % area.columns;
      const width = area.width / area.columns;
      const height = area.height / area.rows;
      return [area.x + column * width, area.y + row * height, width, height];
    }
    const length = (area.to - area.from) / segment.count;
    const along = area.from + index * length;
    if (area.side === "top") return [along, 0, length, area.depth];
    if (area.side === "bottom") return [along, 100 - area.depth, length, area.depth];
    if (area.side === "left") return [0, along, area.depth, length];
    return [100 - area.depth, along, area.depth, length];
  });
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
    segments: info.matrix
      ? panelSegments({
          columns: info.matrix.width,
          rows: info.matrix.height,
          zigzag: false,
          reversed: false,
        })
      : frameSegments(proportionalFrame(info.ledCount)),
  };
}

export function frameLeds(frame: AmbientFrame) {
  return frame.top + frame.right + frame.bottom + frame.left;
}
