import { useSyncExternalStore } from "react";
import type { Item } from "@foxytail/contracts";
import type { MusicQueue, Playlists } from "@foxytail/features";
import { MoreButton, useContextMenu } from "./ContextMenu";
import { Icon } from "./Icon";

function TrackRow({
  track,
  playBusy,
  queueReady,
  playlist,
  onPlay,
  onQueue,
  onAdd,
  onAlbum,
}: {
  track: Item;
  playBusy: boolean;
  queueReady: boolean;
  playlist: { added: boolean; busy: boolean } | null;
  onPlay: () => void;
  onQueue: () => void;
  onAdd: () => void;
  onAlbum: (() => void) | null;
}) {
  const album = typeof track.metadata.album === "string" ? track.metadata.album : null;
  const context = useContextMenu(`${track.title} actions`, () => [
    { label: "Play", icon: "play", disabled: playBusy, onSelect: onPlay },
    { label: "Add to queue", icon: "plus", disabled: !queueReady, onSelect: onQueue },
    ...(playlist
      ? [
          {
            label: "Add to playlist",
            icon: "music" as const,
            disabled: playlist.added || playlist.busy,
            onSelect: onAdd,
          },
        ]
      : []),
    ...(onAlbum ? [{ label: "Go to album", icon: "disk" as const, onSelect: onAlbum }] : []),
  ]);
  return (
    <li onContextMenu={context.triggerProps.onContextMenu}>
      <div className="music-track-copy">
        <h2>{track.title}</h2>
        {typeof track.metadata.artist === "string" && <span>{track.metadata.artist}</span>}
        {album &&
          (onAlbum ? (
            <button type="button" className="link-button" onClick={onAlbum}>
              {album}
            </button>
          ) : (
            <span>{album}</span>
          ))}
      </div>
      <div className="actions">
        <button
          className="icon-button"
          aria-label={`Play ${track.title}`}
          disabled={playBusy}
          onClick={onPlay}
        >
          <Icon name="play" filled />
        </button>
        {playlist && (
          <button disabled={playlist.added || playlist.busy} onClick={onAdd}>
            Add to playlist
          </button>
        )}
        <MoreButton inline label={`More for ${track.title}`} onOpen={context.openFrom} />
      </div>
      {context.menu}
    </li>
  );
}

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
          <TrackRow
            key={track.id}
            track={track}
            playBusy={queueState.busy}
            queueReady={queueState.loaded && !queueState.busy}
            playlist={
              state.selected?.kind === "manual"
                ? {
                    added: state.selected.items.some((item) => item.id === track.id),
                    busy: state.busy || state.loading,
                  }
                : null
            }
            onPlay={() => void run(() => play([track.id]))}
            onQueue={() =>
              void run(async () => {
                await queue.enqueue([track.id]);
              })
            }
            onAdd={() => void run(() => model.add(track.id))}
            onAlbum={track.release_id ? () => openAlbum(track.release_id!) : null}
          />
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
