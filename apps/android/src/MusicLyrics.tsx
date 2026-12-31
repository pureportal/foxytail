import { ErrorNotice, NoticeHost } from "./Notices";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { AppState, FlatList, Modal, StyleSheet, View, Platform } from "react-native";
import { SafeAreaProvider, SafeAreaView } from "react-native-safe-area-context";
import type { Api } from "@foxytail/sdk";
import type { LyricLine } from "@foxytail/contracts";
import { LyricsView, activeLyrics, message } from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { musicPlaybackSnapshot, type MusicSnapshot } from "./playbackSnapshot";
import { Button, IconButton, useStyles } from "./controls";
import { MusicSleep } from "./MusicSleep";

export function MusicLyrics({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const layout = useMusicLyricsStyles();
  const model = useMemo(() => new LyricsView(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [position, setPosition] = useState(0);
  const [active, setActive] = useState(false);
  const [playback, setPlayback] = useState<MusicSnapshot | null>(null);
  const [snapshotError, setSnapshotError] = useState("");
  const owner = useRef<string | null>(null);
  const refreshPlayback = useRef<() => Promise<void>>(async () => {});
  const list = useRef<FlatList<LyricLine>>(null);
  const selected = new Set(activeLyrics(state.lyrics, position));
  const current = selected.values().next().value;
  useEffect(() => {
    let disposed = false;
    let querying = false;
    const refresh = async () => {
      if (querying || AppState.currentState !== "active") return;
      querying = true;
      try {
        const value = musicPlaybackSnapshot(await Media.musicPlaybackSnapshot());
        if (disposed || AppState.currentState !== "active") return;
        if (owner.current !== value?.id) model.clear();
        owner.current = value?.id ?? null;
        setActive(Boolean(value));
        setPlayback(value);
        setSnapshotError("");
        setPosition(value?.playback.position ?? 0);
        if (value)
          await model.select({
            sessionId: value.source.session_id,
            fileId: value.source.file_id,
            sourceFingerprint: value.source.source_fingerprint,
          });
        else model.clear();
      } catch (error) {
        if (!disposed) {
          model.clear();
          owner.current = null;
          setActive(false);
          setPlayback(null);
        }
        throw error;
      } finally {
        querying = false;
      }
    };
    const refreshView = () =>
      void refresh().catch((error) => {
        if (!disposed && AppState.currentState === "active") setSnapshotError(message(error));
      });
    refreshPlayback.current = refresh;
    refreshView();
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") refreshView();
      else {
        model.clear();
        setActive(false);
        setPlayback(null);
        setSnapshotError("");
      }
    });
    const timer = setInterval(refreshView, state.visible ? 500 : 2000);
    return () => {
      disposed = true;
      if (refreshPlayback.current === refresh) refreshPlayback.current = async () => {};
      clearInterval(timer);
      subscription.remove();
    };
  }, [model, state.visible]);
  useEffect(() => () => model.clear(), [model]);
  useEffect(() => {
    if (current !== undefined && state.visible)
      list.current?.scrollToIndex({ index: current, animated: false, viewPosition: 0.5 });
  }, [current, state.visible]);
  return (
    <>
      {snapshotError && <ErrorNotice message={snapshotError} />}
      <IconButton
        icon="lyrics"
        label="Lyrics"
        disabled={!active}
        action={() => void model.show()}
      />
      <MusicSleep
        key={playback?.id ?? "stopped"}
        playback={playback}
        run={run}
        refresh={() => refreshPlayback.current()}
      />
      <Modal visible={state.visible} onRequestClose={() => model.hide()}>
        <SafeAreaProvider>
          <SafeAreaView style={layout.page}>
            <NoticeHost>
              <View style={styles.row}>
                <Button title="Close lyrics" action={() => model.hide()} />
                <Button
                  title="Refresh lyrics"
                  disabled={state.loading}
                  action={() => void model.show()}
                />
              </View>
              {state.error && <ErrorNotice message={state.error} />}
              {state.loaded && !state.lyrics && <Text style={styles.text}>No lyrics.</Text>}
              <FlatList
                removeClippedSubviews={!Platform.isTV}
                ref={list}
                accessibilityLabel="Lyrics"
                accessibilityState={{ busy: state.loading }}
                data={state.lyrics?.lines ?? []}
                extraData={current}
                keyExtractor={(_, index) => String(index)}
                initialNumToRender={30}
                onScrollToIndexFailed={(failure) =>
                  list.current?.scrollToOffset({
                    offset: failure.averageItemLength * failure.index,
                    animated: false,
                  })
                }
                renderItem={({ item, index }) => (
                  <Text
                    accessibilityState={{ selected: selected.has(index) }}
                    style={[styles.text, layout.line, selected.has(index) && layout.current]}
                  >
                    {item.text || "\u00a0"}
                  </Text>
                )}
              />
            </NoticeHost>
          </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </>
  );
}
function useMusicLyricsStyles() {
  const { theme } = useTheme();
  return useMemo(
    () =>
      StyleSheet.create({
        page: { flex: 1, backgroundColor: theme.colors.background, padding: 16 },
        line: { lineHeight: 30, paddingVertical: 10 },
        current: { color: theme.colors.accent },
      }),
    [theme],
  );
}
