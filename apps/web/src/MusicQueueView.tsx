import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import { MusicQueueTracks, type MusicQueue } from "@foxytail/features";
import { useAddToPlaylist } from "./AddToPlaylist";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { MusicTrackRow } from "./MusicTrackRow";

type Run = (work: () => Promise<void>) => Promise<void>;

function QueueTracks({
  api,
  queue,
  run,
  resume,
  openAlbum,
}: {
  api: Api;
  queue: MusicQueue;
  run: Run;
  resume: () => Promise<void>;
  openAlbum: (release: string) => void;
}) {
  const addToPlaylist = useAddToPlaylist();
  const { queue: current, busy } = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const model = useMemo(() => new MusicQueueTracks(api, queue), [api, queue]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  useEffect(() => {
    void run(() => model.refresh());
  }, [model, run, current.revision, current.position]);
  const playAt = (position: number) =>
    void run(async () => {
      if (position !== current.position) await queue.select(position);
      await resume();
    });
  return (
    <>
      <ol className="rows music-track-list music-queue-tracks" aria-label="Queued tracks">
        {state.tracks.map((track, index) => {
          const position = state.start + index;
          const playing = position === current.position;
          return (
            <MusicTrackRow
              key={`${position}:${track.id}`}
              track={track}
              playing={playing}
              disabled={busy}
              onPlay={() => playAt(position)}
              onAlbum={track.releaseId ? () => openAlbum(track.releaseId!) : null}
              actions={() => [
                {
                  label: "Play",
                  icon: "play",
                  disabled: busy,
                  onSelect: () => playAt(position),
                },
                ...(position > current.position + 1
                  ? [
                      {
                        label: "Play next",
                        icon: "skipForward" as const,
                        disabled: busy,
                        onSelect: () =>
                          void run(async () => {
                            await queue.playNext(position);
                          }),
                      },
                    ]
                  : []),
                {
                  label: "Add to playlist",
                  icon: "music",
                  onSelect: () => addToPlaylist([track.id]),
                },
                ...(track.releaseId
                  ? [
                      {
                        label: "Go to album",
                        icon: "disk" as const,
                        onSelect: () => openAlbum(track.releaseId!),
                      },
                    ]
                  : []),
                "separator",
                {
                  label: "Remove from queue",
                  icon: "close",
                  disabled: busy || playing,
                  onSelect: () =>
                    void run(async () => {
                      await queue.remove(position);
                    }),
                },
              ]}
            />
          );
        })}
      </ol>
      {state.nextCursor && (
        <InfiniteScroll
          cursor={state.nextCursor}
          loading={state.loading}
          label="Loading tracks"
          onMore={() => void run(() => model.more())}
        />
      )}
    </>
  );
}

export function MusicQueueView({
  api,
  queue,
  run,
  resume,
  clear,
  openAlbum,
}: {
  api: Api;
  queue: MusicQueue;
  run: Run;
  resume: () => Promise<void>;
  clear: () => Promise<void>;
  openAlbum: (release: string) => void;
}) {
  const state = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const empty = state.queue.items.length === 0;
  const locked = !state.loaded || state.busy;
  return (
    <section aria-label="Queue" className="music-queue">
      <div className="section-heading">
        <h2>Queue</h2>
        <div className="actions">
          {!empty && (
            <output aria-label="Queue position">
              {state.queue.position + 1} / {state.queue.items.length}
            </output>
          )}
          <button
            className="icon-button"
            aria-label="Refresh queue"
            disabled={state.busy}
            onClick={() => void run(() => queue.restore())}
          >
            <Icon name="refresh" />
          </button>
        </div>
      </div>
      {!empty && (
        <>
          <div className="music-queue-actions">
            <button
              className="primary button-with-icon"
              disabled={locked}
              onClick={() => void run(resume)}
            >
              <Icon name="play" filled />
              Play queue
            </button>
            <button disabled={locked} onClick={() => void run(clear)}>
              Clear queue
            </button>
            <label>
              Repeat
              <select
                value={state.queue.repeatMode}
                disabled={locked}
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
                disabled={locked}
                onChange={(event) =>
                  void run(async () => {
                    await queue.setShuffle(event.target.checked);
                  })
                }
              />
              Shuffle
            </label>
          </div>
          <QueueTracks api={api} queue={queue} run={run} resume={resume} openAlbum={openAlbum} />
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
