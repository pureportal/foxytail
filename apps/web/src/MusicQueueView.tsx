import { useSyncExternalStore } from "react";
import type { MusicQueue } from "@foxytail/features";
import { Icon } from "./Icon";

export function MusicQueueView({
  queue,
  run,
  resume,
  clear,
}: {
  queue: MusicQueue;
  run: (work: () => Promise<void>) => Promise<void>;
  resume: () => Promise<void>;
  clear: () => Promise<void>;
}) {
  const state = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const empty = state.queue.items.length === 0;
  return (
    <section aria-label="Queue" className="music-queue">
      <div className="section-heading">
        <h2>Queue</h2>
        <button
          className="icon-button"
          aria-label="Refresh queue"
          disabled={state.busy}
          onClick={() => void run(() => queue.restore())}
        >
          <Icon name="refresh" />
        </button>
        {!empty && (
          <output aria-label="Queue position">
            {state.queue.position + 1} / {state.queue.items.length}
          </output>
        )}
      </div>
      {!empty && (
        <>
          <div className="music-queue-actions">
            <button
              className="primary button-with-icon"
              disabled={!state.loaded || state.busy || empty}
              onClick={() => void run(resume)}
            >
              <Icon name="play" filled />
              Play queue
            </button>
            <button disabled={!state.loaded || state.busy || empty} onClick={() => void run(clear)}>
              Clear queue
            </button>
          </div>
          <div className="music-queue-options">
            <label>
              Repeat
              <select
                value={state.queue.repeat_mode}
                disabled={!state.loaded || state.busy}
                onChange={(event) =>
                  void run(async () => {
                    await queue.setRepeat(event.target.value as "off" | "all" | "one");
                  })
                }
              >
                <option value="off">Off</option>
                <option value="all">All</option>
                <option value="one">One</option>
              </select>
            </label>
            <label className="music-checkbox">
              <input
                type="checkbox"
                checked={state.queue.shuffle}
                disabled={!state.loaded || state.busy}
                onChange={(event) =>
                  void run(async () => {
                    await queue.setShuffle(event.target.checked);
                  })
                }
              />
              Shuffle
            </label>
          </div>
        </>
      )}
      {state.loaded && empty && (
        <div className="empty-state" role="status">
          <Icon name="music" />
          <h2>Your queue is empty</h2>
        </div>
      )}
    </section>
  );
}
