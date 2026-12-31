import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import type { PlaylistSummary } from "@foxytail/contracts";
import type { Playlists } from "@foxytail/features";
import { Icon } from "./Icon";
import { Modal } from "./Modal";

export type AddToPlaylist = (tracks: string[]) => void;

const AddToPlaylistContext = createContext<AddToPlaylist | null>(null);

type Run = (work: () => Promise<void>) => Promise<void>;

function PlaylistPicker({
  model,
  run,
  tracks,
  close,
}: {
  model: Playlists;
  run: Run;
  tracks: string[];
  close: () => void;
}) {
  const [name, setName] = useState("");
  const [matches, setMatches] = useState<PlaylistSummary[] | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let obsolete = false;
    const timer = setTimeout(
      () =>
        void run(async () => {
          const found = await model.findManual(name);
          if (!obsolete) setMatches(found);
        }),
      name ? 250 : 0,
    );
    return () => {
      obsolete = true;
      clearTimeout(timer);
    };
  }, [model, run, name]);
  const add = (target: Parameters<Playlists["addTo"]>[0]) =>
    void run(async () => {
      setSaving(true);
      try {
        await model.addTo(target, tracks);
        close();
      } finally {
        setSaving(false);
      }
    });
  return (
    <Modal
      title="Add to playlist"
      steady="compact"
      onClose={close}
      busy={saving}
      className="playlist-picker-modal"
    >
      <form
        className="playlist-picker-name"
        aria-label="Create playlist"
        onSubmit={(event) => {
          event.preventDefault();
          add({ name });
        }}
      >
        <input
          required
          aria-label="Playlist name"
          placeholder="Find or create a playlist"
          maxLength={120}
          value={name}
          disabled={saving}
          onChange={(event) => setName(event.target.value)}
        />
        <button className="primary" disabled={saving || !name.trim()}>
          Create
        </button>
      </form>
      <ul className="playlist-picker-list" aria-label="Playlists" aria-busy={!matches || undefined}>
        {matches?.map((playlist) => (
          <li key={playlist.id}>
            <button disabled={saving} onClick={() => add({ id: playlist.id })}>
              <Icon name="music" />
              {playlist.name}
            </button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}

export function AddToPlaylistProvider({
  model,
  run,
  children,
}: {
  model: Playlists;
  run: Run;
  children: ReactNode;
}) {
  const [tracks, setTracks] = useState<string[] | null>(null);
  const close = useCallback(() => setTracks(null), []);
  return (
    <AddToPlaylistContext value={setTracks}>
      {children}
      {tracks && <PlaylistPicker model={model} run={run} tracks={tracks} close={close} />}
    </AddToPlaylistContext>
  );
}

export function useAddToPlaylist() {
  const add = useContext(AddToPlaylistContext);
  if (!add) throw new Error("AddToPlaylistProvider is required");
  return add;
}
