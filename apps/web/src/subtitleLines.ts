export type SubtitleLine = { start: number; end: number; text: string };

export function subtitleLines(media: HTMLMediaElement | null): SubtitleLine[] {
  if (!media) return [];
  return Array.from(media.textTracks)
    .filter((track) => track.kind === "subtitles" && track.mode === "hidden")
    .flatMap((track) => Array.from(track.cues ?? []))
    .filter((cue): cue is VTTCue => cue instanceof VTTCue)
    .map((cue) => ({
      start: cue.startTime,
      end: cue.endTime,
      text: cue.getCueAsHTML().textContent ?? "",
    }))
    .toSorted((a, b) => a.start - b.start);
}
