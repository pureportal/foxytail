import type { components } from "@foxytail/contracts";
import { formatBytes } from "./request-progress.ts";

type DownloadSpace = components["schemas"]["DownloadSpace"];

export type SpaceSegment = {
  key: "used" | "planned" | "buffer" | "spare";
  label: string;
  size: string;
  share: number;
};

export type SpaceForecast = {
  segments: SpaceSegment[];
  spare: string;
  fit: string | null;
  short: boolean;
};

function fitLabel(fitting: number, waiting: number) {
  const queued = fitting + waiting;
  if (!queued) return null;
  if (!waiting)
    return queued === 1 ? "Room for the queued download" : `Room for all ${queued} downloads`;
  return `Room for ${fitting} of ${queued} downloads`;
}

export function downloadSpaceForecast(space: DownloadSpace): SpaceForecast {
  const total = Math.max(space.total, 1);
  const available = Math.min(space.available, space.total);
  const planned = Math.min(space.planned, available);
  const buffer = Math.min(space.buffer, available - planned);
  const spare = available - planned - buffer;
  const segments: [SpaceSegment["key"], string, number][] = [
    ["used", "Used", space.total - available],
    ["planned", "Queued", planned],
    ["buffer", "Reserve", buffer],
    ["spare", "Spare", spare],
  ];
  return {
    segments: segments.map(([key, label, bytes]) => ({
      key,
      label,
      size: formatBytes(bytes) ?? "0 GB",
      share: bytes / total,
    })),
    spare: formatBytes(spare) ?? "0 GB",
    fit: fitLabel(space.fitting, space.waiting),
    short: space.waiting > 0 || space.available < space.buffer,
  };
}
