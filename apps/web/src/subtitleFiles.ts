const maxSubtitleBytes = 8 * 1024 * 1024;

export function decodeSubtitle(bytes: Uint8Array): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch (error) {
    if (error instanceof TypeError) return new TextDecoder("windows-1252").decode(bytes);
    throw error;
  }
}

function styledTimestamp(value: string | undefined): string | null {
  const match = /^(\d+):(\d{2}):(\d{2})[.:](\d{1,3})$/.exec(value?.trim() ?? "");
  if (!match) return null;
  const [, hours, minutes, seconds, fraction] = match;
  return `${hours!.padStart(2, "0")}:${minutes}:${seconds}.${fraction!.padEnd(3, "0")}`;
}

function styledCueText(value: string): string {
  return value
    .replace(/\{[^}]*\}/g, "")
    .replace(/\\[Nn]/g, "\n")
    .replace(/\\h/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

function styledSubtitleToVtt(text: string): string {
  const cues: { start: string; end: string; body: string }[] = [];
  let inEvents = false;
  let format: string[] = [];
  for (const line of text.split("\n")) {
    const value = line.trim();
    if (value.startsWith("[")) {
      inEvents = value.toLowerCase() === "[events]";
      format = [];
    } else if (inEvents && /^format:/i.test(value)) {
      format = value
        .slice(value.indexOf(":") + 1)
        .split(",")
        .map((name) => name.trim().toLowerCase());
    } else if (inEvents && /^dialogue:/i.test(value)) {
      const fields = value.slice(value.indexOf(":") + 1).split(",");
      const start = styledTimestamp(fields[format.indexOf("start")]);
      const end = styledTimestamp(fields[format.indexOf("end")]);
      const raw = fields.slice(format.indexOf("text")).join(",");
      const body = styledCueText(raw);
      if (start && end && body && !/\{[^}]*\\p[1-9]/.test(raw)) cues.push({ start, end, body });
    }
  }
  if (cues.length === 0) throw new Error("This subtitle file has no subtitles.");
  const ordered = cues.toSorted((a, b) => a.start.localeCompare(b.start));
  return `WEBVTT\n\n${ordered.map((cue) => `${cue.start} --> ${cue.end}\n${cue.body}`).join("\n\n")}\n`;
}

export function subtitleFileToVtt(name: string, bytes: Uint8Array): string {
  if (bytes.length > maxSubtitleBytes) throw new Error("This subtitle file is too large.");
  const extension = name.split(".").pop()?.toLowerCase();
  if (extension !== "srt" && extension !== "vtt" && extension !== "ass" && extension !== "ssa")
    throw new Error("Choose an SRT, WebVTT, ASS or SSA subtitle file.");
  const text = decodeSubtitle(bytes).replace(/^﻿/, "").replace(/\r\n?/g, "\n");
  if (extension === "ass" || extension === "ssa") return styledSubtitleToVtt(text);
  if (extension === "vtt") {
    if (!text.startsWith("WEBVTT")) throw new Error("This WebVTT file is damaged.");
    return text;
  }
  const converted = text.replace(
    /(\d{1,2}:\d{2}:\d{2}),(\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g,
    (_, start, startMs, end, endMs) =>
      `${start.padStart(8, "0")}.${startMs.padEnd(3, "0")} --> ${end.padStart(8, "0")}.${endMs.padEnd(3, "0")}`,
  );
  if (!converted.includes("-->")) throw new Error("This SRT file has no subtitles.");
  return `WEBVTT\n\n${converted}`;
}
