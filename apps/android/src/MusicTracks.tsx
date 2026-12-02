import { Text } from "./ThemedText";
import { useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import type { MusicQueue, Playlists } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import Media from "./specs/NativeMedia";

export function MusicTracks({
  model,
  run,
  play,
  queue,
}: {
  model: Playlists;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
}) {
  const styles = useStyles();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const queueState = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      accessibilityLabel="Tracks"
      data={state.tracks}
      keyExtractor={(track) => track.id}
      ListHeaderComponent={
        <Button
          title="Refresh tracks"
          disabled={state.trackLoading}
          action={() => void run(() => model.refresh())}
        />
      }
      renderItem={({ item: track }) => (
        <View style={styles.item}>
          <Text style={styles.heading}>{track.title}</Text>
          {typeof track.metadata.artist === "string" && (
            <Text style={styles.text}>{track.metadata.artist}</Text>
          )}
          {typeof track.metadata.album === "string" && (
            <Text style={styles.text}>{track.metadata.album}</Text>
          )}
          <View style={styles.row}>
            <Button title="Play" action={() => void run(() => play([track.id]))} />
            <Button
              title="Add to queue"
              disabled={queueState.busy}
              action={() =>
                void run(async () => {
                  await queue.enqueue([track.id]);
                  await Media.syncMusicQueue();
                })
              }
            />
            {state.selected?.kind === "manual" && (
              <Button
                title="Add to playlist"
                disabled={
                  state.busy ||
                  state.loading ||
                  !state.selected ||
                  state.selected.items.some((item) => item.id === track.id)
                }
                action={() => void run(() => model.add(track.id))}
              />
            )}
          </View>
        </View>
      )}
      ListFooterComponent={
        state.nextCursor ? (
          <Button
            title="More tracks"
            disabled={state.trackLoading}
            action={() => void run(() => model.moreTracks())}
          />
        ) : undefined
      }
    />
  );
}
