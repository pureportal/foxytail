import { memo, useEffect, useRef, useSyncExternalStore } from "react";
import type { LyricLine } from "@foxytail/contracts";
import { LyricsView, activeLyrics, type LyricsSession } from "@foxytail/features";
import { Reveal } from "./Reveal";
import { Spinner } from "./Spinner";

const Line = memo(function Line({
  line,
  index,
  active,
}: {
  line: LyricLine;
  index: number;
  active: boolean;
}) {
  return (
    <li data-lyric={index} aria-current={active ? "true" : undefined}>
      {line.text || "\u00a0"}
    </li>
  );
});

export function Lyrics({
  model,
  source,
  position,
}: {
  model: LyricsView;
  source: LyricsSession | null;
  position: number;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const view = useRef<HTMLDivElement>(null);
  const active = activeLyrics(state.lyrics, position);
  const selected = new Set(active);
  const index = active[0];
  useEffect(() => {
    void model.select(source);
  }, [model, source?.session_id, source?.file_id, source?.source_fingerprint]);
  useEffect(() => () => model.detach(), [model]);
  useEffect(() => {
    if (index === undefined || !state.visible) return;
    const container = view.current;
    const line = container?.querySelector<HTMLElement>(`[data-lyric="${index}"]`);
    if (container && line) {
      const top = line.offsetTop;
      if (
        top < container.scrollTop ||
        top + line.offsetHeight > container.scrollTop + container.clientHeight
      )
        container.scrollTop = Math.max(0, top - container.clientHeight / 2);
    }
  }, [index, state.visible]);
  return (
    <>
      <button
        disabled={!source && !state.visible}
        aria-expanded={state.visible}
        onClick={() => {
          if (state.visible) model.hide();
          else void model.show();
        }}
      >
        {state.visible ? "Hide lyrics" : "Lyrics"}
      </button>
      <Reveal show={state.visible && Boolean(source)}>
        <section aria-label="Lyrics" aria-busy={state.loading}>
          <button disabled={state.loading} onClick={() => void model.show()}>
            {state.loading && <Spinner />}
            Refresh lyrics
          </button>
          {state.error && <p role="alert">{state.error}</p>}
          {state.lyrics && (
            <div className="lyrics" ref={view}>
              <ol>
                {state.lyrics.lines.map((line, index) => (
                  <Line key={index} line={line} index={index} active={selected.has(index)} />
                ))}
              </ol>
            </div>
          )}
          {state.loaded && !state.lyrics && <p>No lyrics.</p>}
        </section>
      </Reveal>
    </>
  );
}
