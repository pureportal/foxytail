import { useState, useSyncExternalStore } from "react";
import { FlatList, Platform, View } from "react-native";
import type { MusicArtist } from "@foxytail/contracts";
import type { MusicLibrary } from "@foxytail/features";
import { Button, pageScroll } from "./controls";
import type { Api } from "@foxytail/sdk";
import { MusicArtistRow } from "./MusicArtistRow";
import { MusicMetadataEditor } from "./MusicMetadataEditor";
import { useEndlessList } from "./useEndlessList";

export function MusicArtists({
  api,
  admin,
  model,
  run,
  select,
}: {
  api: Api;
  admin: boolean;
  model: MusicLibrary;
  run: (work: () => Promise<void>) => Promise<void>;
  select: (artist: MusicArtist | null) => Promise<void>;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [editor, setEditor] = useState<string | null>(null);
  const endless = useEndlessList(
    Boolean(state.artistCursor),
    state.loading,
    () => void run(() => model.moreArtists()),
  );
  return (
    <>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        {...pageScroll}
        {...endless}
        accessibilityLabel="Artists"
        data={state.artists}
        keyExtractor={(artist) => artist.id}
        ListHeaderComponent={
          state.artist ? (
            <View style={{ flexDirection: "row" }}>
              <Button
                title="All artists"
                disabled={state.loading}
                action={() => void run(() => select(null))}
              />
            </View>
          ) : undefined
        }
        renderItem={({ item: artist }) => (
          <MusicArtistRow
            api={api}
            artist={artist}
            selected={state.artist?.id === artist.id}
            open={() => void run(() => select(artist))}
            edit={admin ? () => setEditor(artist.id) : undefined}
          />
        )}
      />
      {editor && admin && (
        <MusicMetadataEditor
          api={api}
          kind="artist"
          id={editor}
          close={() => setEditor(null)}
          onChange={() => model.reloadMetadata()}
          onArtworkChange={async (artwork) => model.updateArtwork("artist", editor, artwork)}
        />
      )}
    </>
  );
}
