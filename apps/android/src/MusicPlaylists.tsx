import { useEffect, useState, useSyncExternalStore } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import type { PlaylistSummary } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import type { MusicQueue, Playlists } from "@foxytail/features";
import { useActionMenu, type MenuEntry } from "./ActionMenu";
import { showDialog } from "./ConfirmDialog";
import {
  Button,
  IconButton,
  LoadFailed,
  Loading,
  pageScroll,
  SearchField,
  useStyles,
} from "./controls";
import { EmptyCatalog } from "./EmptyCatalog";
import { Icon } from "./Icon";
import { KeptScreen } from "./KeptScreen";
import { MusicPlaylistDetail } from "./MusicPlaylistDetail";
import { MusicPlaylistForm } from "./MusicPlaylistForm";
import { UpgradeButton } from "./plan/UpgradeButton";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { useEndlessList } from "./useEndlessList";
import { usePullToRefresh } from "./usePullToRefresh";

function PlaylistRow({
  playlist,
  open,
  entries,
}: {
  playlist: PlaylistSummary;
  open: () => void;
  entries: () => MenuEntry[];
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { open: openMenu, pressProps, menu } = useActionMenu(playlist.name, entries);
  const { radius } = themeMetrics(theme);
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable
        {...pressProps}
        accessibilityRole="button"
        accessibilityLabel={playlist.name}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={open}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          minHeight: 60,
          paddingHorizontal: 8,
          paddingVertical: 8,
          borderRadius: radius,
          backgroundColor: focused || pressed ? palette.surfaceHover : undefined,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: -2,
        })}
      >
        <View
          style={{
            width: 44,
            height: 44,
            borderRadius: radius,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.raised,
          }}
        >
          <Icon name="music" size={20} color={focused ? palette.accent : palette.muted} />
        </View>
        <Text numberOfLines={1} style={[textStyles.label, { flex: 1 }]}>
          {playlist.name}
        </Text>
        {playlist.kind === "smart" && (
          <Text style={[textStyles.small, { color: palette.muted }]}>Smart</Text>
        )}
      </Pressable>
      {!Platform.isTV && openMenu && (
        <IconButton icon="ellipsis" label={`More for ${playlist.name}`} action={openMenu} />
      )}
      {menu}
    </View>
  );
}

export function MusicPlaylists({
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
  const [creating, setCreating] = useState(false);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const pullRefresh = usePullToRefresh(run, () => model.refresh());
  const disabled = state.busy || state.playlistLoading;
  const endless = useEndlessList(
    Boolean(state.playlistNextCursor),
    disabled,
    () => void run(() => model.morePlaylists()),
  );
  const { playlistSearch, playlistQuery } = state;
  useEffect(() => {
    if (playlistSearch.trim() === playlistQuery) return;
    const timer = setTimeout(() => void run(() => model.searchPlaylists()), 400);
    return () => clearTimeout(timer);
  }, [playlistSearch, playlistQuery, model, run]);
  const open = (playlist: PlaylistSummary) => void run(() => model.select(playlist.id));
  const entries = (playlist: PlaylistSummary): MenuEntry[] => [
    {
      title: "Play",
      icon: "play",
      action: () => void run(async () => play(await model.trackIds(playlist.id))),
    },
    { title: "Open", icon: "music", action: () => open(playlist) },
    {
      title: "Delete playlist",
      icon: "trash",
      destructive: true,
      disabled,
      action: () =>
        showDialog(`Delete ${playlist.name}?`, "Your music files will be kept.", [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: () => void run(() => model.delete(playlist)),
          },
        ]),
    },
  ];
  return (
    <>
      <KeptScreen active={!state.selectedId}>
        <FlatList
          removeClippedSubviews={!Platform.isTV}
          {...pageScroll}
          {...endless}
          refreshControl={pullRefresh}
          keyboardShouldPersistTaps="handled"
          accessibilityLabel="Playlists"
          data={state.playlists}
          keyExtractor={(playlist) => playlist.id}
          ListHeaderComponent={
            <View style={{ gap: 8, marginBottom: 8 }}>
              <View style={styles.row}>
                <Button
                  primary
                  icon="plus"
                  title="Create playlist"
                  disabled={state.busy}
                  action={() => setCreating(true)}
                />
                {state.playlistSearchable && (
                  <SearchField
                    accessibilityLabel="Playlist search"
                    style={{ flex: 1, minWidth: 200, maxWidth: 480 }}
                    maxLength={200}
                    value={state.playlistSearch}
                    editable={!state.busy}
                    onChangeText={(value) => model.setPlaylistSearch(value)}
                    onSubmitEditing={() => void run(() => model.searchPlaylists())}
                    returnKeyType="search"
                  />
                )}
              </View>
            </View>
          }
          ListEmptyComponent={
            state.playlistLoading ? (
              <Loading label="Loading playlists" />
            ) : state.playlistFailed ? (
              <LoadFailed retry={() => void run(() => model.refresh())} />
            ) : (
              <EmptyCatalog title={state.playlistQuery ? "No playlists" : "No playlists yet"} />
            )
          }
          renderItem={({ item: playlist }) =>
            smartLocked && playlist.kind === "smart" ? (
              <View style={[styles.item, styles.row]}>
                <Text style={[styles.text, { flex: 1 }]}>{playlist.name}</Text>
                <UpgradeButton label={`Upgrade: ${playlist.name}`} />
              </View>
            ) : (
              <PlaylistRow
                playlist={playlist}
                open={() => open(playlist)}
                entries={() => entries(playlist)}
              />
            )
          }
        />
      </KeptScreen>
      {state.selectedId !== "" && (
        <MusicPlaylistDetail
          key={state.selectedId}
          model={model}
          queue={queue}
          run={run}
          play={play}
          addTracks={addTracks}
          openAlbum={openAlbum}
          smartLocked={smartLocked}
        />
      )}
      {creating && (
        <MusicPlaylistForm
          model={model}
          run={run}
          smartLocked={smartLocked}
          close={() => setCreating(false)}
        />
      )}
    </>
  );
}
