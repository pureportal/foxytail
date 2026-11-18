import { useEffect, useRef, type RefObject } from "react";
import { captionStyle, type PlayerPreferences } from "./playerPreferences";
import { renderCues, watchCues } from "./subtitleCues";

export function SubtitleOverlay({
  element,
  preferences,
  shift,
}: {
  element: RefObject<HTMLMediaElement | null>;
  preferences: PlayerPreferences;
  shift: number;
}) {
  const content = useRef<HTMLDivElement>(null);
  const applied = useRef(new WeakMap<TextTrackCue, { start: number; end: number }>());
  const shiftRef = useRef(shift);
  const refresh = useRef<() => void>(() => undefined);
  const applyShift = useRef((video: HTMLMediaElement) => {
    for (const track of Array.from(video.textTracks)) {
      if (track.kind !== "subtitles" || track.mode !== "hidden") continue;
      for (const cue of Array.from(track.cues ?? [])) {
        let source = applied.current.get(cue);
        if (!source) {
          source = { start: cue.startTime, end: cue.endTime };
          applied.current.set(cue, source);
        }
        const start = Math.max(0, source.start + shiftRef.current);
        const end = Math.max(0, source.end + shiftRef.current);
        if (cue.startTime !== start) cue.startTime = start;
        if (cue.endTime !== end) cue.endTime = end;
      }
    }
  });
  useEffect(() => {
    shiftRef.current = shift;
    if (element.current) applyShift.current(element.current);
    refresh.current();
  }, [element, shift]);
  useEffect(() => {
    const video = element.current;
    if (!video) return;
    const watcher = watchCues(video, (cues) => {
      if (content.current) renderCues(content.current, cues);
    });
    const loaded = () => {
      applyShift.current(video);
      watcher.update();
    };
    refresh.current = watcher.update;
    video.addEventListener("load", loaded, true);
    return () => {
      refresh.current = () => undefined;
      video.removeEventListener("load", loaded, true);
      watcher.stop();
    };
  }, [element]);
  return (
    <div
      ref={content}
      className="player-captions"
      data-position={preferences.subtitlePosition}
      data-style={preferences.subtitleStyle}
      aria-hidden="true"
      style={captionStyle(preferences)}
    />
  );
}
