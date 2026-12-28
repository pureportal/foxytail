import type { Segment, SegmentCorrection } from "@foxytail/contracts";
import { correct_segments, detect_segments, get_item_tracks, type Api } from "@foxytail/sdk";
import { chapterTime } from "./movies.ts";
import { parseTimestamp } from "./playback-tracks.ts";

export type SegmentField = "introStart" | "introEnd" | "creditsStart" | "creditsEnd";
export type SegmentTimes = Record<SegmentField, string>;

export const segmentFieldLabels: Record<SegmentField, string> = {
  introStart: "Intro start",
  introEnd: "Intro end",
  creditsStart: "Credits start",
  creditsEnd: "Credits end",
};

export function segmentTimes(segments: readonly Segment[]): SegmentTimes {
  const time = (kind: Segment["kind"], edge: "start" | "end") => {
    const segment = segments.find((entry) => entry.kind === kind);
    return segment ? chapterTime(segment[edge]) : "";
  };
  return {
    introStart: time("intro", "start"),
    introEnd: time("intro", "end"),
    creditsStart: time("credits", "start"),
    creditsEnd: time("credits", "end"),
  };
}

function range(start: string, end: string) {
  if (!start.trim() && !end.trim()) return null;
  const from = parseTimestamp(start);
  const to = parseTimestamp(end);
  if (from === null || to === null) throw new Error("Enter times like 00:01:30.");
  if (from >= to) throw new Error("The start has to be before the end.");
  return { start: from, end: to };
}

export type EpisodeSegments = { fileId: string; corrected: boolean; times: SegmentTimes };

export async function loadEpisodeSegments(api: Api, item: string): Promise<EpisodeSegments> {
  const file = (await get_item_tracks(api, { id: item })).files[0];
  if (!file) throw new Error("This episode has no file.");
  return {
    fileId: file.fileId,
    corrected: file.segmentsCorrected,
    times: segmentTimes(file.segments),
  };
}

export async function saveEpisodeSegments(api: Api, fileId: string, times: SegmentTimes) {
  await correct_segments(api, { id: fileId }, segmentCorrection(times));
}

export async function detectEpisodeSegments(api: Api, fileId: string) {
  await detect_segments(api, { id: fileId });
}

export function segmentCorrection(times: SegmentTimes): SegmentCorrection {
  return {
    intro: range(times.introStart, times.introEnd),
    credits: range(times.creditsStart, times.creditsEnd),
  };
}
