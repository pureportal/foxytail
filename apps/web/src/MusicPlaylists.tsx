import { useEffect, useState, useSyncExternalStore } from "react";
import type { Playlist, SmartPlaylistRules } from "@foxytail/contracts";
import { newPlaylistRules, playlistRulesReady, type Playlists } from "@foxytail/features";
import { PlaylistRulesEditor } from "./PlaylistRulesEditor";
import { useConfirm } from "./Confirmation";
import "./playlist-editor.css";
import { ActionDialog } from "./ActionDialog";
import { Modal } from "./Modal";
import { Icon } from "./Icon";
import { UpgradeButton } from "./plan/UpgradeButton";

type Props = {
  model: Playlists;
  run: (work: () => Promise<void>) => Promise<void>;
  mayLeave: () => Promise<boolean>;
  play: (items: string[], position?: number) => Promise<void>;
  queueBusy: boolean;
  addTracks: () => void;
  smartLocked: boolean;
};

function PlaylistForm({
  model,
  run,
  smartLocked,
  selected,
  close,
}: Pick<Props, "model" | "run" | "smartLocked"> & { selected?: Playlist; close: () => void }) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [name, setName] = useState(selected?.name ?? "");
  const [smart, setSmart] = useState(selected?.kind === "smart");
  const [rules, setRules] = useState<SmartPlaylistRules>(selected?.rules ?? newPlaylistRules());
  const upgrade = smart && smartLocked;
  const dirty =
    name !== (selected?.name ?? "") ||
    smart !== (selected?.kind === "smart") ||
    (smart && JSON.stringify(rules) !== JSON.stringify(selected?.rules ?? newPlaylistRules()));
  useEffect(() => {
    if (smart && !smartLocked) void run(() => model.loadLibraries());
  }, [model, run, smart, smartLocked]);
  return (
    <form
      className="playlist-form"
      aria-label={selected ? "Edit playlist" : "Create playlist"}
      data-unsaved={dirty || undefined}
      aria-busy={state.busy}
      onSubmit={(event) => {
        event.preventDefault();
        void run(async () => {
          if (selected) await model.saveRules(name, rules);
          else {
            await model.create(name, smart ? rules : undefined);
            setName("");
          }
          close();
        });
      }}
    >
      <fieldset disabled={state.busy}>
        <label>
          Playlist name
          <input
            required
            maxLength={120}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {!selected && (
          <label>
            Type
            <select
              value={smart ? "smart" : "manual"}
              onChange={(event) => setSmart(event.target.value === "smart")}
            >
              <option value="manual">Manual</option>
              <option value="smart">Smart</option>
            </select>
          </label>
        )}
      </fieldset>
      {upgrade ? (
        <UpgradeButton className="primary" />
      ) : (
        <>
          {smart && (
            <PlaylistRulesEditor
              value={rules}
              change={setRules}
              libraries={state.libraries}
              librariesLoaded={state.librariesLoaded}
              librariesLoading={state.librariesLoading}
              refreshLibraries={() => void run(() => model.loadLibraries())}
              disabled={state.busy}
            />
          )}
          <button
            className="primary"
            disabled={state.busy || !name.trim() || (smart && !playlistRulesReady(rules))}
          >
            {selected ? "Save playlist" : "Create playlist"}
          </button>
        </>
      )}
    </form>
  );
}

function SelectedPlaylist({
  selected,
  model,
  run,
  mayLeave,
  play,
  queueBusy,
  addTracks,
  smartLocked,
}: Props & { selected: Playlist }) {
  const confirm = useConfirm();
  const { busy, loading } = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [editing, setEditing] = useState(false);
  const [page, setPage] = useState(0);
  const currentPage = Math.min(page, Math.max(0, Math.ceil(selected.items.length / 50) - 1));
  const offset = currentPage * 50;
  return (
    <div className="playlist-detail">
      <div className="section-heading">
        <h3>{selected.name}</h3>
        <div className="actions">
          {selected.kind === "manual" && <button onClick={addTracks}>Add tracks</button>}
          {selected.kind === "smart" && (
            <button
              disabled={busy || loading}
              onClick={() => {
                void run(async () => {
                  if (!editing || (await mayLeave())) setEditing(!editing);
                });
              }}
            >
              {editing ? "Cancel editing" : "Edit rules"}
            </button>
          )}
          <button
            className="icon-button"
            aria-label="Reload playlist"
            disabled={busy || loading}
            onClick={() =>
              void run(async () => {
                if (await mayLeave()) await model.select(selected.id);
              })
            }
          >
            <Icon name="refresh" />
          </button>
          <button
            disabled={busy || loading || !selected.items.length || selected.has_more || queueBusy}
            onClick={() => void run(() => play(selected.items.map((track) => track.id)))}
          >
            Play playlist
          </button>
          <button
            disabled={busy || loading}
            onClick={() => {
              void run(async () => {
                if (
                  await confirm(
                    `${selected.name} will be removed. Your music files will be kept.`,
                    "Delete playlist",
                  )
                )
                  await model.delete();
              });
            }}
          >
            Delete playlist
          </button>
        </div>
      </div>
      {editing && (
        <Modal title="Edit playlist" onClose={() => setEditing(false)} busy={busy}>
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
      {selected.has_more && (
        <p role="status">Add rules to reduce this playlist to 10,000 tracks.</p>
      )}
      {!selected.items.length && <p role="status">No tracks</p>}
      <ul className="rows" aria-label="Playlist tracks">
        {selected.items.slice(offset, offset + 50).map((track, index) => (
          <li key={track.id}>
            <span>{track.title}</span>
            <button
              disabled={queueBusy || selected.has_more}
              aria-label={`Play ${track.title}`}
              onClick={() =>
                void run(() =>
                  play(
                    selected.items.map((item) => item.id),
                    offset + index,
                  ),
                )
              }
            >
              Play
            </button>
            {selected.kind === "manual" && (
              <button
                disabled={busy || loading}
                onClick={() => void run(() => model.remove(track.id))}
              >
                Remove from playlist
              </button>
            )}
          </li>
        ))}
      </ul>
      {selected.items.length > 50 && (
        <nav className="actions" aria-label="Playlist pages">
          <button disabled={currentPage === 0} onClick={() => setPage(currentPage - 1)}>
            Previous tracks
          </button>
          <output>
            {offset + 1}–{Math.min(offset + 50, selected.items.length)} of {selected.items.length}
          </output>
          <button
            disabled={offset + 50 >= selected.items.length}
            onClick={() => setPage(currentPage + 1)}
          >
            Next tracks
          </button>
        </nav>
      )}
    </div>
  );
}

export function MusicPlaylists(props: Props) {
  const state = useSyncExternalStore(props.model.subscribe, props.model.getSnapshot);
  return (
    <section aria-label="Playlists" className="music-playlists">
      <div className="section-heading">
        <h2>Playlists</h2>
        <ActionDialog label="Create playlist" icon="plus" primary disabled={state.busy}>
          {(close) => (
            <PlaylistForm
              model={props.model}
              run={props.run}
              smartLocked={props.smartLocked}
              close={close}
            />
          )}
        </ActionDialog>
      </div>
      {(state.playlistNextCursor || state.playlistHasPrevious || state.playlistQuery) && (
        <>
          <form
            className="actions"
            role="search"
            aria-label="Playlists"
            onSubmit={(event) => {
              event.preventDefault();
              void props.run(() => props.model.searchPlaylists());
            }}
          >
            <label>
              Playlist search
              <input
                type="search"
                maxLength={200}
                value={state.playlistSearch}
                onChange={(event) => props.model.setPlaylistSearch(event.target.value)}
                disabled={state.busy}
              />
            </label>
            <button disabled={state.busy || state.playlistLoading}>Search playlists</button>
          </form>
          <nav className="actions" aria-label="Saved playlists">
            <button
              disabled={state.busy || state.playlistLoading || !state.playlistHasPrevious}
              onClick={() => void props.run(() => props.model.previousPlaylists())}
            >
              Previous playlists
            </button>
            <button
              disabled={state.busy || state.playlistLoading || !state.playlistNextCursor}
              onClick={() => void props.run(() => props.model.nextPlaylists())}
            >
              Next playlists
            </button>
          </nav>
        </>
      )}
      {state.selectedId ? (
        <button
          className="media-back button-with-icon"
          disabled={state.busy}
          onClick={() =>
            void props.run(async () => {
              if (await props.mayLeave()) await props.model.select("");
            })
          }
        >
          <Icon name="back" />
          Back to playlists
        </button>
      ) : (
        <ul className="playlist-list">
          {state.playlists.map((playlist) => (
            <li key={playlist.id}>
              {props.smartLocked && playlist.kind === "smart" ? (
                <>
                  <span>
                    <Icon name="music" />
                    <strong>{playlist.name}</strong>
                  </span>
                  <UpgradeButton />
                </>
              ) : (
                <button
                  disabled={state.busy || state.playlistLoading}
                  onClick={() => void props.run(() => props.model.select(playlist.id))}
                >
                  <Icon name="music" />
                  <strong>{playlist.name}</strong>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {state.playlistLoading && <p role="status">Loading playlists</p>}
      {!state.playlistLoading && !state.playlists.length && state.playlistQuery && (
        <p role="status">No playlists</p>
      )}
      {!state.selectedId &&
        !state.playlistLoading &&
        !state.playlists.length &&
        !state.playlistQuery && (
          <div className="empty-state">
            <Icon name="music" />
            <h2>No playlists yet</h2>
          </div>
        )}
      {state.loading && <p role="status">Loading playlist</p>}
      {state.selected && (
        <SelectedPlaylist key={state.selected.id} {...props} selected={state.selected} />
      )}
    </section>
  );
}
