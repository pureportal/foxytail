import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { FlatList, Platform, View } from "react-native";
import type { PlaylistSummary } from "@foxytail/contracts";
import type { Playlists } from "@foxytail/features";
import { Button, Input, Loading } from "./controls";
import { ThemedModal } from "./ThemedModal";

type AddToPlaylist = (tracks: string[]) => void;

const AddToPlaylistContext = createContext<AddToPlaylist | null>(null);

type Run = (work: () => Promise<void>) => Promise<void>;

const listHeight = Platform.isTV ? 220 : 280;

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
      name ? 400 : 0,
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
    <ThemedModal title="Add to playlist" close={close} closeDisabled={saving}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
        <Input
          accessibilityLabel="Playlist name"
          placeholder="Find or create a playlist"
          style={{ flex: 1 }}
          value={name}
          maxLength={120}
          editable={!saving}
          returnKeyType="done"
          onChangeText={setName}
        />
        <Button
          primary
          title="Create"
          disabled={saving || !name.trim()}
          action={() => add({ name })}
        />
      </View>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        accessibilityLabel="Playlists"
        keyboardShouldPersistTaps="handled"
        style={{ height: listHeight, flexGrow: 0, flexShrink: 1 }}
        data={matches ?? []}
        keyExtractor={(playlist) => playlist.id}
        ListEmptyComponent={matches ? undefined : <Loading label="Loading playlists" />}
        renderItem={({ item: playlist, index }) => (
          <Button
            icon="music"
            title={playlist.name}
            preferredFocus={index === 0 && !name}
            disabled={saving}
            action={() => add({ id: playlist.id })}
          />
        )}
      />
    </ThemedModal>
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
  return (
    <AddToPlaylistContext value={setTracks}>
      {children}
      {tracks && (
        <PlaylistPicker model={model} run={run} tracks={tracks} close={() => setTracks(null)} />
      )}
    </AddToPlaylistContext>
  );
}

export function useAddToPlaylist() {
  const add = useContext(AddToPlaylistContext);
  if (!add) throw new Error("AddToPlaylistProvider is required");
  return add;
}
