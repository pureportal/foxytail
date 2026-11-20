export type AmbientMode = "foxytail" | "screen";
export type AmbientSide = "top" | "right" | "bottom" | "left";

export type AmbientEdgeArea = {
  kind: "edge";
  side: AmbientSide;
  from: number;
  to: number;
  depth: number;
};

export type AmbientGridArea = {
  kind: "grid";
  x: number;
  y: number;
  width: number;
  height: number;
  columns: number;
  rows: number;
  serpentine: boolean;
};

export type AmbientArea = AmbientEdgeArea | AmbientGridArea;

export type AmbientSegment = {
  start: number;
  count: number;
  reversed: boolean;
  area: AmbientArea;
};

export type AmbientController = {
  id: string;
  name: string;
  host: string;
  ledCount: number;
  rgbw: boolean;
  segments: AmbientSegment[];
};

export type AmbientSettings = {
  enabled: boolean;
  mode: AmbientMode;
  brightness: number;
  smoothingMs: number;
  blackBars: boolean;
  controllers: AmbientController[];
};

export type WledDevice = { name: string; host: string };

export type WledInfo = {
  name: string;
  ledCount: number;
  rgbw: boolean;
  matrix: { width: number; height: number } | null;
};

export const ambientSides: { id: AmbientSide; label: string }[] = [
  { id: "top", label: "Top" },
  { id: "right", label: "Right" },
  { id: "bottom", label: "Bottom" },
  { id: "left", label: "Left" },
];

export const ambientModes: { id: AmbientMode; label: string }[] = [
  { id: "foxytail", label: "Foxytail" },
  { id: "screen", label: "Whole screen" },
];

export const ambientBrightnessSteps = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

export const ambientSmoothingLevels = [
  { value: 0, label: "Off" },
  { value: 60, label: "Low" },
  { value: 120, label: "Medium" },
  { value: 250, label: "High" },
];

export const ambientLedLimit = 4096;

export const defaultAmbientSettings: AmbientSettings = {
  enabled: true,
  mode: "foxytail",
  brightness: 100,
  smoothingMs: 120,
  blackBars: true,
  controllers: [],
};

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
}

function bounded(value: unknown, minimum: number, maximum: number, fallback: number) {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(maximum, Math.max(minimum, Math.round(value)))
    : fallback;
}

function text(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function parseArea(value: unknown): AmbientArea {
  const area = record(value);
  if (area.kind === "grid")
    return {
      kind: "grid",
      x: bounded(area.x, 0, 99, 0),
      y: bounded(area.y, 0, 99, 0),
      width: bounded(area.width, 1, 100, 100),
      height: bounded(area.height, 1, 100, 100),
      columns: bounded(area.columns, 1, 256, 1),
      rows: bounded(area.rows, 1, 256, 1),
      serpentine: area.serpentine === true,
    };
  const side = ambientSides.some((entry) => entry.id === area.side)
    ? (area.side as AmbientSide)
    : "top";
  const from = bounded(area.from, 0, 99, 0);
  return {
    kind: "edge",
    side,
    from,
    to: bounded(area.to, from + 1, 100, 100),
    depth: bounded(area.depth, 1, 50, 12),
  };
}

function parseSegment(value: unknown): AmbientSegment {
  const segment = record(value);
  const area = parseArea(segment.area);
  return {
    start: bounded(segment.start, 0, ambientLedLimit - 1, 0),
    count:
      area.kind === "grid"
        ? area.columns * area.rows
        : bounded(segment.count, 1, ambientLedLimit, 1),
    reversed: segment.reversed === true,
    area,
  };
}

function parseController(value: unknown): AmbientController | null {
  const controller = record(value);
  const id = text(controller.id);
  const host = text(controller.host);
  if (!id || !host) return null;
  return {
    id,
    name: text(controller.name) || host,
    host,
    ledCount: bounded(controller.ledCount, 1, ambientLedLimit, 1),
    rgbw: controller.rgbw === true,
    segments: Array.isArray(controller.segments) ? controller.segments.map(parseSegment) : [],
  };
}

export function parseAmbientSettings(value: string | null): AmbientSettings {
  if (!value) return defaultAmbientSettings;
  const settings = record(JSON.parse(value));
  return {
    enabled: settings.enabled !== false,
    mode: settings.mode === "screen" ? "screen" : "foxytail",
    brightness: bounded(settings.brightness, 10, 100, defaultAmbientSettings.brightness),
    smoothingMs: bounded(settings.smoothingMs, 0, 1000, defaultAmbientSettings.smoothingMs),
    blackBars: settings.blackBars !== false,
    controllers: Array.isArray(settings.controllers)
      ? settings.controllers.flatMap((entry) => parseController(entry) ?? [])
      : [],
  };
}

export function ambientSegmentLabel(segment: AmbientSegment) {
  const area = segment.area;
  const place =
    area.kind === "grid"
      ? `Grid ${area.columns}×${area.rows}`
      : (ambientSides.find((side) => side.id === area.side)?.label ?? area.side);
  return `${place} · ${segment.count} LEDs`;
}

export function ambientLedRange(segment: AmbientSegment) {
  return `${segment.start + 1}–${segment.start + segment.count}`;
}

export function parseWledInfo(value: string): WledInfo {
  const info = record(JSON.parse(value));
  const matrix = record(info.matrix);
  return {
    name: text(info.name),
    ledCount: bounded(info.ledCount, 1, ambientLedLimit, 1),
    rgbw: info.rgbw === true,
    matrix:
      typeof matrix.width === "number" && typeof matrix.height === "number"
        ? { width: matrix.width, height: matrix.height }
        : null,
  };
}

export function parseWledDevices(value: string): WledDevice[] {
  const devices: unknown = JSON.parse(value);
  return Array.isArray(devices)
    ? devices.flatMap((entry) => {
        const device = record(entry);
        const host = text(device.host);
        return host ? [{ name: text(device.name) || host, host }] : [];
      })
    : [];
}
