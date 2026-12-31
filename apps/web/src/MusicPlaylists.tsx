import { useEffect, useSyncExternalStore } from "react";
import type { PlaylistSummary } from "@foxytail/contracts";
import type { MusicQueue, Playlists } from "@foxytail/features";
import { ActionDialog } from "./ActionDialog";
import { useConfirm } from "./Confirmation";
import { useContextMenu } from "./ContextMenu";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { LoadFailed } from "./LoadFailed";
import { PlaylistDetail } from "./PlaylistDetail";
import { PlaylistForm } from "./PlaylistForm";
import { UpgradeButton } from "./plan/UpgradeButton";
import { SearchField } from "./SearchField";
import { SectionSpinner } from "./Spinner";
import type { MusicDetail, ReturnTo } from "./routes";
import { useCatalogFocus } from "./useCatalogFocus";
import { useDetailScroll } from "./useDetailScroll";
import "./playlists.css";

function PlaylistCard({
  playlist,
  disabled,
  onOpen,
  onPlay,
  onDelete,
}: {
  playlist: PlaylistSummary;
  disabled: boolean;
  onOpen: () => void;
  onPlay: () => void;
  onDelete: () => void;
}) {
  const context = useContextMenu(`${playlist.name} actions`, () => [
    { label: "Play", icon: "play", onSelect: onPlay },
    { label: "Open", icon: "music", onSelect: onOpen },
    "separator",
    { label: "Delete playlist", icon: "trash", danger: true, onSelect: onDelete },
  ]);
  return (
    <li data-media-id={playlist.id}>
      <button disabled={disabled} onClick={onOpen} {...context.triggerProps}>
        <Icon name="music" />
        <strong>{playlist.name}</strong>
      </button>
      {context.menu}
    </li>
  );
}

export function MusicPlaylists({
  model,
  queue,
  run,
  mayLeave,
  play,
  detail,
  onPlaylist,
  back,
  addTracks,
  openAlbum,
  smartLocked,
}: {
  model: Playlists;
  queue: MusicQueue;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  play: (items: string[], position?: number) => Promise<void>;
  detail: MusicDetail | null;
  onPlaylist: (id: string) => void;
  back: ReturnTo;
  addTracks: () => void;
  openAlbum: (release: string) => void;
  smartLocked: boolean;
}) {
  const confirm = useConfirm();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const opened = detail?.kind === "playlist" ? detail.id : null;
  const browsingAlbum = detail?.kind === "album";
  const keepScroll = useDetailScroll(opened);
  const { list } = useCatalogFocus(opened ?? undefined);
  useEffect(() => {
    if (!browsingAlbum && model.getSnapshot().selectedId !== (opened ?? ""))
      void run(() => model.select(opened ?? ""));
  }, [model, run, opened, browsingAlbum]);
  const { playlistSearch, playlistQuery } = state;
  useEffect(() => {
    if (playlistSearch.trim() === playlistQuery) return;
    const timer = setTimeout(() => void run(() => model.searchPlaylists()), 300);
    return () => clearTimeout(timer);
  }, [playlistSearch, playlistQuery, model, run]);
  if (opened) {
    const selected = state.selected?.id === opened ? state.selected : null;
    return (
      <section aria-label="Playlists" className="music-playlists">
        <button className="media-back button-with-icon" disabled={state.busy} onClick={back.action}>
          <Icon name="back" />
          {back.label}
        </button>
        {state.loading && !selected && <SectionSpinner label="Loading playlist" />}
        {state.failed && !state.loading && !selected && (
          <LoadFailed retry={() => void run(() => model.select(opened))} />
        )}
        {selected && (
          <PlaylistDetail
            key={selected.id}
            selected={selected}
            model={model}
            queue={queue}
            run={run}
            mayLeave={mayLeave}
            play={play}
            onDeleted={back.action}
            addTracks={addTracks}
            openAlbum={openAlbum}
            smartLocked={smartLocked}
          />
        )}
      </section>
    );
  }
  const remove = (playlist: PlaylistSummary) =>
    void run(async () => {
      if (
        await confirm(
          `${playlist.name} will be removed. Your music files will be kept.`,
          "Delete playlist",
        )
      )
        await model.delete(playlist);
    });
  return (
    <section aria-label="Playlists" className="music-playlists">
      <div className="section-heading">
        <h2>Playlists</h2>
        <ActionDialog label="Create playlist" icon="plus" primary steady disabled={state.busy}>
          {(close) => (
            <PlaylistForm
              model={model}
              run={run}
              smartLocked={smartLocked}
              close={() => {
                close();
                const { selectedId } = model.getSnapshot();
                if (selectedId) onPlaylist(selectedId);
              }}
            />
          )}
        </ActionDialog>
      </div>
      {state.playlistSearchable && (
        <form
          className="actions"
          role="search"
          aria-label="Playlists"
          onSubmit={(event) => {
            event.preventDefault();
            void run(() => model.searchPlaylists());
          }}
        >
          <SearchField
            label="Playlist search"
            value={state.playlistSearch}
            onChange={(value) => model.setPlaylistSearch(value)}
          />
        </form>
      )}
      <ul ref={list} className="playlist-list">
        {state.playlists.map((playlist) =>
          smartLocked && playlist.kind === "smart" ? (
            <li key={playlist.id}>
              <span>
                <Icon name="music" />
                <strong>{playlist.name}</strong>
              </span>
              <UpgradeButton />
            </li>
          ) : (
            <PlaylistCard
              key={playlist.id}
              playlist={playlist}
              disabled={state.busy}
              onOpen={() => {
                keepScroll();
                onPlaylist(playlist.id);
              }}
              onPlay={() => void run(async () => play(await model.trackIds(playlist.id)))}
              onDelete={() => remove(playlist)}
            />
          ),
        )}
      </ul>
      {state.playlistNextCursor && (
        <InfiniteScroll
          cursor={state.playlistNextCursor}
          loading={state.busy || state.playlistLoading}
          label="Loading more playlists"
          onMore={() => void run(() => model.morePlaylists())}
        />
      )}
      {!state.playlists.length &&
        (state.playlistLoading ? (
          <SectionSpinner label="Loading playlists" />
        ) : state.playlistFailed ? (
          <LoadFailed retry={() => void run(() => model.refresh())} />
        ) : state.playlistQuery ? (
          <p role="status">No playlists</p>
        ) : (
          <div className="empty-state">
            <Icon name="music" />
            <h2>No playlists yet</h2>
          </div>
        ))}
    </section>
  );
}
