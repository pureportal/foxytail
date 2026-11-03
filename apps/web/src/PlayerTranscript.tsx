import { useEffect, useRef, useState, type RefObject } from "react";
import { chapterTime } from "@foxytail/features";
import { subtitleLines } from "./subtitleLines";

const followPauseMilliseconds = 5000;

export function PlayerTranscript({
  element,
  position,
  timeline,
  subtitleDelay,
  onSeek,
}: {
  element: RefObject<HTMLMediaElement | null>;
  position: number;
  timeline: number;
  subtitleDelay: number;
  onSeek: (position: number) => void;
}) {
  const [lines, setLines] = useState(() => subtitleLines(element.current));
  const [query, setQuery] = useState("");
  const list = useRef<HTMLOListElement>(null);
  const browsed = useRef(0);
  useEffect(() => {
    const media = element.current;
    if (!media) return;
    const reload = () => setLines(subtitleLines(media));
    reload();
    media.addEventListener("load", reload, true);
    return () => media.removeEventListener("load", reload, true);
  }, [element, subtitleDelay]);
  const search = query.trim().toLowerCase();
  const shown = search ? lines.filter((line) => line.text.toLowerCase().includes(search)) : lines;
  const time = position - timeline;
  const active = shown.findIndex((line) => line.start <= time && time < line.end);
  useEffect(() => {
    const container = list.current;
    const row = container?.children[active];
    if (!container || !(row instanceof HTMLElement) || search) return;
    if (performance.now() - browsed.current < followPauseMilliseconds) return;
    container.scrollTop = row.offsetTop - container.clientHeight / 2;
  }, [active, search]);
  return (
    <div className="player-transcript">
      <input
        type="search"
        aria-label="Search subtitles"
        placeholder="Search"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {shown.length === 0 ? (
        <p role="status">No lines found</p>
      ) : (
        <ol
          ref={list}
          onWheel={() => {
            browsed.current = performance.now();
          }}
          onTouchMove={() => {
            browsed.current = performance.now();
          }}
        >
          {shown.map((line, index) => (
            <li key={`${line.start}-${index}`}>
              <button
                aria-current={index === active ? "true" : undefined}
                onClick={() => onSeek(line.start + timeline)}
              >
                <time>{chapterTime(line.start + timeline)}</time>
                <span>{line.text}</span>
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
