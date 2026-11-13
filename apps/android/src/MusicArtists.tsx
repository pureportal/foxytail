import { useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import type { MusicArtist } from "@foxytail/contracts";
import type { MusicLibrary } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import type { Api } from "@foxytail/sdk";
import { ArtworkImage } from "./ArtworkImage";
import { ArtworkEditor } from "./ArtworkEditor";
import { MusicMetadataEditor } from "./MusicMetadataEditor";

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
  const styles = useStyles();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [editor, setEditor] = useState<string | null>(null);
  return (
    <>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        accessibilityLabel="Artists"
        data={state.artists}
        keyExtractor={(artist) => artist.id}
        ListHeaderComponent={
          <Button
            title="All artists"
            disabled={state.loading}
            action={() => void run(() => select(null))}
          />
        }
        renderItem={({ item: artist }) => (
          <View style={styles.item}>
            {artist.artwork && <ArtworkImage api={api} artwork={artist.artwork} />}
            {admin && (
              <Button
                title="Edit artist"
                label={`Edit artist ${artist.name}`}
                action={() => setEditor(artist.id)}
              />
            )}
            {admin && (
              <ArtworkEditor
                api={api}
                kind="artist"
                id={artist.id}
                title={artist.name}
                run={run}
                onChange={async (artwork) => model.updateArtwork("artist", artist.id, artwork)}
              />
            )}
            <Button
              title={artist.name}
              selected={state.artist?.id === artist.id}
              disabled={state.loading}
              action={() => void run(() => select(artist))}
            />
          </View>
        )}
        ListFooterComponent={
          state.artistCursor ? (
            <Button
              title="More artists"
              disabled={state.loading}
              action={() => void run(() => model.moreArtists())}
            />
          ) : undefined
        }
      />
      {editor && admin && (
        <MusicMetadataEditor
          api={api}
          kind="artist"
          id={editor}
          close={() => setEditor(null)}
          onChange={() => model.reloadMetadata()}
        />
      )}
    </>
  );
}
