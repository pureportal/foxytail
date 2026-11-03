import { useEffect, useRef, type RefObject } from "react";
import { captionStyle, type PlayerPreferences } from "./playerPreferences";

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
    const tracks = new Set<TextTrack>();
    let displayed: VTTCue[] = [];
    const update = () => {
      const current = Array.from(video.textTracks);
      for (const track of tracks) {
        if (!current.includes(track)) {
          track.removeEventListener("cuechange", update);
          tracks.delete(track);
        }
      }
      for (const track of current) {
        if (!tracks.has(track)) {
          tracks.add(track);
          track.addEventListener("cuechange", update);
        }
      }
      const time = video.currentTime;
      const cues = current
        .filter((track) => track.kind === "subtitles" && track.mode === "hidden")
        .flatMap((track) => Array.from(track.cues ?? []))
        .filter(
          (cue): cue is VTTCue =>
            cue instanceof VTTCue && cue.startTime <= time && time < cue.endTime,
        );
      if (cues.length === displayed.length && cues.every((cue, index) => cue === displayed[index]))
        return;
      displayed = cues;
      content.current?.replaceChildren(
        ...cues.map((cue) => {
          const caption = document.createElement("span");
          caption.append(cue.getCueAsHTML());
          return caption;
        }),
      );
    };
    const loaded = () => {
      applyShift.current(video);
      update();
    };
    refresh.current = update;
    const events = ["seeked", "timeupdate", "emptied"];
    for (const event of events) video.addEventListener(event, update);
    video.addEventListener("load", loaded, true);
    video.textTracks.addEventListener("addtrack", update);
    video.textTracks.addEventListener("removetrack", update);
    update();
    return () => {
      refresh.current = () => undefined;
      for (const event of events) video.removeEventListener(event, update);
      video.removeEventListener("load", loaded, true);
      video.textTracks.removeEventListener("addtrack", update);
      video.textTracks.removeEventListener("removetrack", update);
      for (const track of tracks) track.removeEventListener("cuechange", update);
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
