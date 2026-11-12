import { useSyncExternalStore } from "react";
import type { MusicQueue, Playlists } from "@foxytail/features";
import { Icon } from "./Icon";

export function MusicTracks({
  model,
  queue,
  run,
  play,
  choosePlaylist,
  openAlbum,
}: {
  model: Playlists;
  queue: MusicQueue;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  choosePlaylist: () => void;
  openAlbum: (release: string) => void;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const queueState = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  return (
    <section aria-label="Tracks" className="music-tracks">
      <div className="section-heading">
        <h2>Tracks</h2>
        {state.tracks.length > 0 && (
          <button onClick={choosePlaylist}>
            {state.selected?.kind === "manual" ? state.selected.name : "Choose playlist"}
          </button>
        )}
      </div>
      {state.trackLoading && !state.tracks.length && <p role="status">Loading tracks</p>}
      {!state.trackLoading && !state.tracks.length && (
        <div className="empty-state" role="status">
          <Icon name="music" />
          <h2>No tracks yet</h2>
        </div>
      )}
      <ul className="rows music-track-list">
        {state.tracks.map((track) => (
          <li key={track.id}>
            <div className="music-track-copy">
              <h2>{track.title}</h2>
              {typeof track.metadata.artist === "string" && <span>{track.metadata.artist}</span>}
              {typeof track.metadata.album === "string" &&
                (track.release_id ? (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => openAlbum(track.release_id!)}
                  >
                    {track.metadata.album}
                  </button>
                ) : (
                  <span>{track.metadata.album}</span>
                ))}
            </div>
            <div className="actions">
              <button
                className="icon-button"
                aria-label={`Play ${track.title}`}
                disabled={queueState.busy}
                onClick={() => void run(() => play([track.id]))}
              >
                <Icon name="play" filled />
              </button>
              <button
                disabled={!queueState.loaded || queueState.busy}
                onClick={() =>
                  void run(async () => {
                    await queue.enqueue(track.id);
                  })
                }
              >
                Add to queue
              </button>
              {state.selected?.kind === "manual" && (
                <button
                  disabled={
                    state.busy ||
                    state.loading ||
                    state.selected.items.some((item) => item.id === track.id)
                  }
                  onClick={() => void run(() => model.add(track.id))}
                >
                  Add to playlist
                </button>
              )}
            </div>
          </li>
        ))}
      </ul>
      {state.nextCursor && (
        <button disabled={state.trackLoading} onClick={() => void run(() => model.moreTracks())}>
          More tracks
        </button>
      )}
    </section>
  );
}
