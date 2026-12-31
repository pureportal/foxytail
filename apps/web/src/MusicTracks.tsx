import { useSyncExternalStore } from "react";
import type { Item } from "@foxytail/contracts";
import type { MusicQueue, Playlists } from "@foxytail/features";
import { useAddToPlaylist } from "./AddToPlaylist";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { LoadFailed } from "./LoadFailed";
import { MusicTrackRow } from "./MusicTrackRow";
import { trackActions } from "./trackActions";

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
  const addToPlaylist = useAddToPlaylist();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const queueState = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const playlist = state.selected?.kind === "manual" ? state.selected : null;
  const playlistFull = (track: Item) =>
    state.busy || state.loading || playlist!.items.some((item) => item.id === track.id);
  const add = (track: Item) => void run(() => model.add(track.id));
  const actions = (track: Item) =>
    trackActions({
      track,
      queue,
      run,
      play: () => void run(() => play([track.id])),
      addToPlaylist,
      openAlbum,
    });
  return (
    <section aria-label="Tracks" className="music-tracks">
      <div className="section-heading">
        <h2>Tracks</h2>
        <button
          className={state.tracks.length > 0 ? undefined : "invisible"}
          onClick={choosePlaylist}
        >
          {playlist ? playlist.name : "Choose playlist"}
        </button>
      </div>
      {state.trackLoading && !state.tracks.length && <p role="status">Loading tracks</p>}
      {!state.trackLoading && !state.tracks.length && state.trackFailed && (
        <LoadFailed retry={() => void run(() => model.refresh())} />
      )}
      {!state.trackLoading && !state.tracks.length && !state.trackFailed && (
        <div className="empty-state" role="status">
          <Icon name="music" />
          <h2>No tracks yet</h2>
        </div>
      )}
      <ul className="rows music-track-list">
        {state.tracks.map((track) => (
          <MusicTrackRow
            key={track.id}
            track={track}
            disabled={queueState.busy}
            actions={() => actions(track)}
            onPlay={() => void run(() => play([track.id]))}
            onAlbum={track.releaseId ? () => openAlbum(track.releaseId!) : null}
          >
            {playlist && (
              <button disabled={playlistFull(track)} onClick={() => add(track)}>
                Add to playlist
              </button>
            )}
          </MusicTrackRow>
        ))}
      </ul>
      {state.nextCursor && (
        <InfiniteScroll
          cursor={state.nextCursor}
          loading={state.trackLoading}
          label="Loading more tracks"
          onMore={() => void run(() => model.moreTracks())}
        />
      )}
    </section>
  );
}
