import type { MediaRequest } from "@foxytail/contracts";
import { requestSettled } from "./request-settled.ts";

const day = 24 * 60 * 60 * 1000;
const cinemaDays = 120;

export type RequestRelease = { label: string; upcoming: boolean };

function parse(value: string | null | undefined) {
  if (!value) return null;
  const date = new Date(`${value}T00:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function format(date: Date, now: Date) {
  return date.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

export function requestRelease(request: MediaRequest, now = new Date()): RequestRelease | null {
  if (requestSettled(request)) return null;
  const premiere = parse(request.release?.date);
  const home = parse(request.release?.home_date);
  const television = request.kind === "series" || request.kind === "anime";
  if (premiere && premiere > now)
    return {
      label: `${television ? "Premieres" : "Coming"} ${format(premiere, now)}`,
      upcoming: true,
    };
  if (television) {
    const summary = request.episode_summary;
    return summary && summary.total > 0 && summary.released === 0
      ? { label: "Not aired yet", upcoming: true }
      : null;
  }
  if (home && home > now) return { label: `Digital ${format(home, now)}`, upcoming: true };
  if (premiere && !home && now.getTime() - premiere.getTime() < cinemaDays * day)
    return { label: "In cinemas", upcoming: true };
  return null;
}
