import { useEffect, useRef, useState } from "react";
import type { Chapter } from "@foxytail/contracts";
import { chapterTime, partAt, parseTimestamp } from "@foxytail/features";
import { usePlayerPreview } from "./usePlayerPreview";

export function PlayerTimeline({
  position,
  buffered,
  duration,
  chapters,
  loop,
  previewUrl,
  disabled,
  goingToTime,
  onGoToTime,
  onSeek,
}: {
  position: number;
  buffered: number;
  duration: number;
  chapters: Chapter[];
  loop: { start: number; end: number | null } | null;
  previewUrl?: string | null;
  disabled: boolean;
  goingToTime: boolean;
  onGoToTime: (open: boolean) => void;
  onSeek: (position: number) => void;
}) {
  const [invalidTime, setInvalidTime] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const scrubber = useRef<HTMLDivElement>(null);
  const dragging = useRef<number | null>(null);
  const [scrubbing, setScrubbing] = useState<number | null>(null);
  const [pending, setPending] = useState<{ target: number; from: number } | null>(null);
  const [hovered, setHovered] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(false);
  const commit = (target: number) => {
    setPending({ target, from: position });
    setScrubbing(null);
    onSeek(target);
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    const node = input.current;
    if (!node) return;
    const change = () => commitRef.current(Number(node.value));
    node.addEventListener("change", change);
    return () => node.removeEventListener("change", change);
  }, []);
  useEffect(() => {
    if (pending && !disabled && position !== pending.from) setPending(null);
  }, [pending, position, disabled]);
  const span = duration || 1;
  const shown = scrubbing ?? pending?.target ?? Math.min(position, duration);
  const fraction = (value: number) => Math.min(1, Math.max(0, value / span));
  const pointed = (clientX: number) => {
    const box = scrubber.current!.getBoundingClientRect();
    return box.width > 0 ? Math.min(1, Math.max(0, (clientX - box.left) / box.width)) * span : 0;
  };
  const percent = (value: number) => `${fraction(value) * 100}%`;
  const preview = hovered ?? scrubbing;
  const frame = usePlayerPreview(disabled ? null : previewUrl, preview, duration);
  return (
    <div className="player-timeline">
      <div className="player-position">
        <button
          className={goingToTime ? "player-time invisible" : "player-time"}
          aria-label="Go to time"
          disabled={disabled}
          onClick={() => onGoToTime(true)}
        >
          {chapterTime(shown)}
        </button>
        {goingToTime && (
          <form
            className="player-goto"
            onSubmit={(event) => {
              event.preventDefault();
              const target = parseTimestamp(
                new FormData(event.currentTarget).get("time") as string,
              );
              if (target === null) {
                setInvalidTime(true);
                return;
              }
              commit(Math.min(target, duration));
              onGoToTime(false);
            }}
          >
            <input
              name="time"
              aria-label="Go to time"
              aria-invalid={invalidTime || undefined}
              placeholder="1:23:45"
              autoComplete="off"
              enterKeyHint="go"
              autoFocus
              onChange={() => setInvalidTime(false)}
              onBlur={() => {
                setInvalidTime(false);
                onGoToTime(false);
              }}
            />
          </form>
        )}
      </div>
      <div
        ref={scrubber}
        className="player-scrubber"
        onPointerDown={(event) => {
          if (disabled || (event.pointerType === "mouse" && event.button !== 0)) return;
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          input.current?.focus({ preventScroll: true });
          dragging.current = event.pointerId;
          setScrubbing(pointed(event.clientX));
        }}
        onPointerMove={(event) => {
          if (dragging.current === event.pointerId) setScrubbing(pointed(event.clientX));
          else if (event.pointerType === "mouse") setHovered(pointed(event.clientX));
        }}
        onPointerUp={(event) => {
          if (dragging.current !== event.pointerId) return;
          dragging.current = null;
          commit(pointed(event.clientX));
        }}
        onPointerCancel={(event) => {
          if (dragging.current !== event.pointerId) return;
          dragging.current = null;
          setScrubbing(null);
        }}
        onPointerLeave={() => setHovered(null)}
      >
        <div className="player-rail">
          <span
            className="player-rail-buffered"
            style={{ transform: `scaleX(${fraction(buffered)})` }}
          />
          <span
            className="player-rail-played"
            style={{ transform: `scaleX(${fraction(shown)})` }}
          />
          {loop && (
            <span
              className="player-rail-loop"
              style={{
                left: percent(loop.start),
                width: percent((loop.end ?? Math.max(shown, loop.start)) - loop.start),
              }}
            />
          )}
          {chapters
            .filter((chapter) => chapter.start > 0)
            .map((chapter) => (
              <i key={chapter.index} style={{ left: percent(chapter.start) }} />
            ))}
        </div>
        <span className="player-thumb" style={{ left: percent(shown) }} />
        {preview !== null && !disabled && duration > 0 && (
          <output
            className="player-preview"
            style={{ left: `clamp(5.75rem, ${percent(preview)}, calc(100% - 5.75rem))` }}
          >
            {frame && <img src={frame} alt="" />}
            {partAt(chapters, preview)?.title && <span>{partAt(chapters, preview)?.title}</span>}
            {chapterTime(Math.max(0, Math.min(preview, duration)))}
          </output>
        )}
        <input
          ref={input}
          aria-label="Playback position"
          type="range"
          min={0}
          max={span}
          step={0.1}
          value={shown}
          disabled={disabled}
          onChange={(event) => setScrubbing(Number(event.target.value))}
        />
      </div>
      <button
        className="player-time"
        aria-label={remaining ? "Show total time" : "Show time remaining"}
        onClick={() => setRemaining(!remaining)}
      >
        {remaining ? `−${chapterTime(Math.max(0, duration - shown))}` : chapterTime(duration)}
      </button>
    </div>
  );
}
