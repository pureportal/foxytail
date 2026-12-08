import { showDialog } from "./ConfirmDialog";
import { Text } from "./ThemedText";
import { useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import type { Playlists } from "@foxytail/features";
import { Button, Field, useStyles } from "./controls";
import { MusicPlaylistForm } from "./MusicPlaylistForm";
import { useBack } from "./useBack";
import { UpgradeButton } from "./plan/UpgradeButton";

export function MusicPlaylists({
  model,
  run,
  play,
  smartLocked,
}: {
  model: Playlists;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position?: number) => Promise<void>;
  smartLocked: boolean;
}) {
  const styles = useStyles();
  const [editingId, setEditingId] = useState<string>();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const editing = editingId === state.selectedId;
  useBack(() => {
    if (state.busy) return;
    setEditingId(undefined);
    void run(() => model.select(""));
  }, Boolean(state.selectedId));
  if (state.selectedId)
    return (
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        key={state.selectedId}
        keyboardShouldPersistTaps="handled"
        accessibilityLabel="Playlist tracks"
        data={state.selected?.items ?? []}
        ListEmptyComponent={
          !state.loading && state.selected ? <Text style={styles.text}>No tracks</Text> : undefined
        }
        keyExtractor={(track) => track.id}
        ListHeaderComponent={
          <View style={styles.form}>
            <View style={styles.row}>
              <Button
                preferredFocus
                icon="back"
                title="Back to playlists"
                disabled={state.busy}
                action={() => {
                  setEditingId(undefined);
                  void run(() => model.select(""));
                }}
              />
              <Text style={styles.heading}>{state.selected?.name}</Text>
            </View>
            {state.loading && <Text style={styles.text}>Loading playlist</Text>}
            <View style={styles.row}>
              <Button
                title="Reload playlist"
                disabled={state.busy || state.loading}
                action={() => void run(() => model.select(state.selectedId))}
              />
              {state.selected?.kind === "smart" && (
                <Button
                  title={editing ? "Cancel editing" : "Edit rules"}
                  disabled={state.busy}
                  action={() => setEditingId(editing ? undefined : state.selectedId)}
                />
              )}
              <Button
                title="Play playlist"
                disabled={
                  state.busy ||
                  state.loading ||
                  !state.selected?.items.length ||
                  state.selected.has_more
                }
                action={() => void run(() => play(state.selected!.items!.map((item) => item.id)))}
              />
              <Button
                destructive
                title="Delete playlist"
                disabled={state.busy || state.loading || !state.selected}
                action={() => {
                  const selected = state.selected;
                  if (!selected) return;
                  showDialog("Delete playlist?", selected.name, [
                    { text: "Cancel", style: "cancel" },
                    {
                      text: "Delete",
                      style: "destructive",
                      onPress: () => {
                        const current = model.getSnapshot().selected;
                        if (current?.id === selected.id && current.revision === selected.revision)
                          void run(() => model.delete());
                      },
                    },
                  ]);
                }}
              />
            </View>
            {editing && state.selected?.kind === "smart" && (
              <MusicPlaylistForm
                key={`${state.selected.id}:${state.selected.revision}`}
                model={model}
                run={run}
                smartLocked={smartLocked}
                selected={state.selected}
                saved={() => setEditingId(undefined)}
              />
            )}
            {state.selected?.has_more && (
              <Text style={styles.text}>Add rules to reduce this playlist to 10,000 tracks.</Text>
            )}
          </View>
        }
        renderItem={({ item: track, index }) => (
          <View style={styles.item}>
            <Text style={styles.text}>{track.title}</Text>
            <View style={styles.row}>
              <Button
                title="Play"
                disabled={state.busy || state.loading || state.selected?.has_more}
                action={() =>
                  void run(() =>
                    play(
                      state.selected!.items!.map((item) => item.id),
                      index,
                    ),
                  )
                }
              />
              {state.selected?.kind === "manual" && (
                <Button
                  destructive
                  title="Remove from playlist"
                  disabled={state.busy || state.loading}
                  action={() => void run(() => model.remove(track.id))}
                />
              )}
            </View>
          </View>
        )}
      />
    );
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      key="playlists"
      keyboardShouldPersistTaps="handled"
      accessibilityLabel="Playlists"
      data={state.playlists}
      keyExtractor={(playlist) => playlist.id}
      ListHeaderComponent={
        <View style={styles.form}>
          {(state.playlistNextCursor || state.playlistHasPrevious || state.playlistQuery) && (
            <>
              <Field
                label="Playlist search"
                maxLength={200}
                value={state.playlistSearch}
                editable={!state.busy}
                onChangeText={(value) => model.setPlaylistSearch(value)}
                onSubmitEditing={() => void run(() => model.searchPlaylists())}
                returnKeyType="search"
              />
              <View style={styles.row}>
                <Button
                  title="Search playlists"
                  disabled={state.busy || state.playlistLoading}
                  action={() => void run(() => model.searchPlaylists())}
                />
                <Button
                  title="Previous playlists"
                  disabled={state.busy || state.playlistLoading || !state.playlistHasPrevious}
                  action={() => void run(() => model.previousPlaylists())}
                />
                <Button
                  title="Next playlists"
                  disabled={state.busy || state.playlistLoading || !state.playlistNextCursor}
                  action={() => void run(() => model.nextPlaylists())}
                />
              </View>
            </>
          )}
          {state.playlistLoading && <Text style={styles.text}>Loading playlists</Text>}
          {!state.playlistLoading && !state.playlists.length && state.playlistQuery ? (
            <Text style={styles.text}>No playlists</Text>
          ) : undefined}
          <MusicPlaylistForm model={model} run={run} smartLocked={smartLocked} />
        </View>
      }
      renderItem={({ item: playlist }) =>
        smartLocked && playlist.kind === "smart" ? (
          <View style={[styles.item, styles.row]}>
            <Text style={[styles.text, { flex: 1 }]}>{playlist.name}</Text>
            <UpgradeButton label={`Upgrade: ${playlist.name}`} />
          </View>
        ) : (
          <Button
            title={playlist.name}
            disabled={state.busy}
            action={() => void run(() => model.select(playlist.id))}
          />
        )
      }
    />
  );
}
