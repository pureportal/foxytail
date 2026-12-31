import { useState, useSyncExternalStore } from "react";
import type { Item, Playlist } from "@foxytail/contracts";
import type { MusicQueue, Playlists } from "@foxytail/features";
import { useAddToPlaylist } from "./AddToPlaylist";
import { useConfirm } from "./Confirmation";
import type { MenuAction } from "./ContextMenu";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { MusicTrackRow } from "./MusicTrackRow";
import { PlaylistForm } from "./PlaylistForm";
import { trackActions } from "./trackActions";

const pageSize = 50;

export function PlaylistDetail({
  selected,
  model,
  queue,
  run,
  mayLeave,
  play,
  onDeleted,
  addTracks,
  openAlbum,
  smartLocked,
}: {
  selected: Playlist;
  model: Playlists;
  queue: MusicQueue;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  play: (items: string[], position?: number) => Promise<void>;
  onDeleted: () => void;
  addTracks: () => void;
  openAlbum: (release: string) => void;
  smartLocked: boolean;
}) {
  const confirm = useConfirm();
  const addToPlaylist = useAddToPlaylist();
  const { busy, loading } = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const queueBusy = useSyncExternalStore(queue.subscribe, queue.getSnapshot).busy;
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState(0);
  const disabled = busy || loading;
  const manual = selected.kind === "manual";
  const total = selected.items.length;
  const currentPage = Math.min(page, Math.max(0, Math.ceil(total / pageSize) - 1));
  const offset = currentPage * pageSize;
  const playFrom = (position: number) =>
    void run(() =>
      play(
        selected.items.map((item) => item.id),
        position,
      ),
    );
  const actions = (track: Item, position: number): MenuAction[] => [
    ...trackActions({
      track,
      queue,
      run,
      play: () => playFrom(position),
      addToPlaylist,
      openAlbum,
    }),
    ...(manual
      ? [
          "separator" as const,
          {
            label: "Move up",
            icon: "arrowUp" as const,
            disabled: disabled || position === 0,
            onSelect: () => void run(() => model.move(track.id, -1)),
          },
          {
            label: "Move down",
            icon: "arrowDown" as const,
            disabled: disabled || position + 1 >= total,
            onSelect: () => void run(() => model.move(track.id, 1)),
          },
          {
            label: "Remove from playlist",
            icon: "close" as const,
            disabled,
            onSelect: () => void run(() => model.remove(track.id)),
          },
        ]
      : []),
  ];
  return (
    <div className="playlist-detail">
      <div className="section-heading">
        <h2>{selected.name}</h2>
        <div className="actions">
          <button
            className="primary button-with-icon"
            disabled={disabled || !total || selected.hasMore || queueBusy}
            onClick={() => playFrom(0)}
          >
            <Icon name="play" filled />
            Play playlist
          </button>
          {manual && (
            <button className="button-with-icon" onClick={addTracks}>
              <Icon name="plus" />
              Add tracks
            </button>
          )}
          <button className="button-with-icon" disabled={disabled} onClick={() => setEditing(true)}>
            <Icon name="edit" />
            {manual ? "Rename" : "Edit rules"}
          </button>
          <button
            className="icon-button"
            aria-label="Reload playlist"
            disabled={disabled}
            onClick={() =>
              void run(async () => {
                if (await mayLeave()) await model.select(selected.id);
              })
            }
          >
            <Icon name="refresh" />
          </button>
          <button
            className="icon-button"
            aria-label="Delete playlist"
            disabled={disabled}
            onClick={() =>
              void run(async () => {
                if (
                  await confirm(
                    `${selected.name} will be removed. Your music files will be kept.`,
                    "Delete playlist",
                  )
                ) {
                  await model.delete(selected);
                  onDeleted();
                }
              })
            }
          >
            <Icon name="trash" />
          </button>
        </div>
      </div>
      {editing && (
        <Modal title="Edit playlist" steady onClose={() => setEditing(false)} busy={busy}>
          <PlaylistForm
            key={selected.revision}
            model={model}
            run={run}
            smartLocked={smartLocked}
            selected={selected}
            close={() => setEditing(false)}
          />
        </Modal>
      )}
      {selected.hasMore && <p role="status">Add rules to reduce this playlist to 10,000 tracks.</p>}
      {!total && <p role="status">No tracks</p>}
      <ul className="rows music-track-list" aria-label="Playlist tracks">
        {selected.items.slice(offset, offset + pageSize).map((track, index) => (
          <MusicTrackRow
            key={track.id}
            track={track}
            disabled={queueBusy || selected.hasMore}
            actions={() => actions(track, offset + index)}
            onPlay={() => playFrom(offset + index)}
            onAlbum={track.releaseId ? () => openAlbum(track.releaseId!) : null}
          />
        ))}
      </ul>
      {total > pageSize && (
        <nav className="actions" aria-label="Playlist pages">
          <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            Previous tracks
          </button>
          <output
            className="playlist-page"
            style={{ minInlineSize: `${3 * String(total).length + 5}ch` }}
          >
            {offset + 1}–{Math.min(offset + pageSize, total)} of {total}
          </output>
          <button disabled={offset + pageSize >= total} onClick={() => setPage(currentPage + 1)}>
            Next tracks
          </button>
        </nav>
      )}
    </div>
  );
}
