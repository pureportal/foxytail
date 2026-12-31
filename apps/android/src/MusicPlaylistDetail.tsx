import { useState, useSyncExternalStore } from "react";
import { FlatList, Platform, View } from "react-native";
import type { Item } from "@foxytail/contracts";
import { trackByline, type MusicQueue, type Playlists } from "@foxytail/features";
import type { MenuEntry } from "./ActionMenu";
import { useAddToPlaylist } from "./AddToPlaylist";
import { showDialog } from "./ConfirmDialog";
import { Button, IconButton, LoadFailed, Loading, pageScroll, useStyles } from "./controls";
import { EmptyCatalog } from "./EmptyCatalog";
import { MusicPlaylistForm } from "./MusicPlaylistForm";
import { MusicTrackRow } from "./MusicTrackRow";
import { Text } from "./ThemedText";
import { trackEntries } from "./trackEntries";
import { useBack } from "./useBack";
import { usePullToRefresh } from "./usePullToRefresh";

export function MusicPlaylistDetail({
  model,
  queue,
  run,
  play,
  addTracks,
  openAlbum,
  smartLocked,
}: {
  model: Playlists;
  queue: MusicQueue;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  addTracks: () => void;
  openAlbum: (release: string) => void;
  smartLocked: boolean;
}) {
  const styles = useStyles();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const addToPlaylist = useAddToPlaylist();
  const [editing, setEditing] = useState(false);
  const selected = state.selected;
  const summary =
    selected ?? state.playlists.find((playlist) => playlist.id === state.selectedId) ?? null;
  const tracks = selected?.items ?? [];
  const manual = summary?.kind === "manual";
  const disabled = state.busy || state.loading;
  const reload = () => model.select(state.selectedId);
  const pullRefresh = usePullToRefresh(run, reload);
  const back = () => {
    if (!state.busy) void run(() => model.select(""));
  };
  useBack(back);
  const playFrom = (position: number) =>
    void run(() =>
      play(
        tracks.map((track) => track.id),
        position,
      ),
    );
  const remove = () => {
    if (!selected) return;
    showDialog(`Delete ${selected.name}?`, "Your music files will be kept.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => void run(() => model.delete(selected)),
      },
    ]);
  };
  const entries = (track: Item, position: number): MenuEntry[] => [
    ...trackEntries({
      track,
      queue,
      run,
      play: () => playFrom(position),
      addToPlaylist,
      openAlbum,
    }),
    ...(manual
      ? [
          {
            title: "Move up",
            icon: "arrowUp" as const,
            disabled: disabled || position === 0,
            action: () => void run(() => model.move(track.id, -1)),
          },
          {
            title: "Move down",
            icon: "arrowDown" as const,
            disabled: disabled || position + 1 >= tracks.length,
            action: () => void run(() => model.move(track.id, 1)),
          },
          {
            title: "Remove from playlist",
            icon: "close" as const,
            disabled,
            action: () => void run(() => model.remove(track.id)),
          },
        ]
      : []),
  ];
  return (
    <>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        {...pageScroll}
        refreshControl={pullRefresh}
        accessibilityLabel="Playlist tracks"
        data={tracks}
        keyExtractor={(track) => track.id}
        ListHeaderComponent={
          <>
            <View style={styles.row}>
              <Button
                preferredFocus
                icon="back"
                title="Back to playlists"
                disabled={state.busy}
                action={back}
              />
            </View>
            <View style={[styles.row, { justifyContent: "space-between", marginBottom: 8 }]}>
              <Text accessibilityRole="header" style={[styles.heading, { flexShrink: 1 }]}>
                {summary?.name}
              </Text>
              <View style={styles.row}>
                <Button
                  primary
                  icon="play"
                  title="Play playlist"
                  disabled={disabled || !tracks.length || selected?.hasMore}
                  action={() => playFrom(0)}
                />
                {manual && (
                  <IconButton
                    icon="plus"
                    label="Add tracks"
                    disabled={disabled}
                    action={addTracks}
                  />
                )}
                <IconButton
                  icon="edit"
                  label={summary?.kind === "smart" ? "Edit rules" : "Rename playlist"}
                  disabled={disabled || !selected}
                  action={() => setEditing(true)}
                />
                <IconButton
                  icon="refresh"
                  label="Reload playlist"
                  disabled={disabled}
                  action={() => void run(reload)}
                />
                <IconButton
                  icon="trash"
                  label="Delete playlist"
                  disabled={disabled || !selected}
                  action={remove}
                />
              </View>
            </View>
            {selected?.hasMore && (
              <Text style={styles.text}>Add rules to reduce this playlist to 10,000 tracks.</Text>
            )}
          </>
        }
        ListEmptyComponent={
          state.loading ? (
            <Loading label="Loading playlist" />
          ) : state.failed ? (
            <LoadFailed retry={() => void run(reload)} />
          ) : selected ? (
            <EmptyCatalog title="No tracks" />
          ) : undefined
        }
        renderItem={({ item: track, index }) => (
          <MusicTrackRow
            title={track.title}
            number={String(index + 1)}
            detail={trackByline(track)}
            disabled={disabled || Boolean(selected?.hasMore)}
            play={() => playFrom(index)}
            entries={() => entries(track, index)}
          />
        )}
      />
      {editing && selected && (
        <MusicPlaylistForm
          key={`${selected.id}:${selected.revision}`}
          model={model}
          run={run}
          smartLocked={smartLocked}
          selected={selected}
          close={() => setEditing(false)}
        />
      )}
    </>
  );
}
