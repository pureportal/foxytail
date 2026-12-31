import { ErrorNotice } from "./Notices";
import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { AppState, FlatList, Platform, View } from "react-native";
import type { Item } from "@foxytail/contracts";
import { ApiError, type Api } from "@foxytail/sdk";
import { message, MusicQueueTracks, trackByline, type MusicQueue } from "@foxytail/features";
import type { MenuEntry } from "./ActionMenu";
import { useAddToPlaylist } from "./AddToPlaylist";
import { Button, IconButton, pageScroll, useStyles } from "./controls";
import { EmptyCatalog } from "./EmptyCatalog";
import { MusicLyrics } from "./MusicLyrics";
import { MusicTrackRow } from "./MusicTrackRow";
import { nativePlaybackId } from "./playbackSnapshot";
import Media from "./specs/NativeMedia";

export function MusicQueueControls({
  api,
  run,
  play,
  queue,
  openAlbum,
  onCleared,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items?: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
  openAlbum: (release: string) => void;
  onCleared: () => void;
}) {
  const styles = useStyles();
  const addToPlaylist = useAddToPlaylist();
  const state = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const listing = useMemo(() => new MusicQueueTracks(api, queue), [api, queue]);
  const listed = useSyncExternalStore(listing.subscribe, listing.getSnapshot);
  const [error, setError] = useState("");
  const { revision, position: current } = state.queue;
  useEffect(() => {
    void run(() => listing.refresh());
  }, [listing, run, revision, current]);
  useEffect(() => {
    let disposed = false;
    let querying = false;
    const refresh = async () => {
      if (querying || AppState.currentState !== "active" || queue.getSnapshot().busy) return;
      querying = true;
      try {
        const snapshot = JSON.parse(await Media.musicPlaybackSnapshot()) as {
          error_code?: string | null;
        };
        if (snapshot.error_code) throw new ApiError(snapshot.error_code, 0);
        if (disposed || AppState.currentState !== "active") return;
        await queue.restore({ background: true });
        if (!disposed) setError("");
      } catch (failure) {
        if (!disposed) setError(message(failure));
      } finally {
        querying = false;
      }
    };
    const subscription = AppState.addEventListener("change", () => void refresh());
    const timer = setInterval(() => void refresh(), 10000);
    return () => {
      disposed = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, [queue]);
  async function stopMusic() {
    const snapshot = JSON.parse(await Media.musicPlaybackSnapshot()) as {
      active: boolean;
      playback_id?: string;
    };
    if (snapshot.playback_id) await Media.stopPlayback(nativePlaybackId(snapshot.playback_id));
  }
  async function changeQueue(work: () => Promise<unknown>) {
    await queue.restore();
    await work();
    await Media.syncMusicQueue();
  }
  const playAt = (position: number) =>
    void run(async () => {
      if (position !== current) await queue.select(position);
      await play();
    });
  const entries = (track: Item, position: number): MenuEntry[] => [
    { title: "Play", icon: "play", action: () => playAt(position) },
    ...(position > current + 1
      ? [
          {
            title: "Play next",
            icon: "skipForward" as const,
            action: () => void run(() => changeQueue(() => queue.playNext(position))),
          },
        ]
      : []),
    { title: "Add to playlist", icon: "music", action: () => addToPlaylist([track.id]) },
    ...(track.releaseId
      ? [
          {
            title: "Go to album",
            icon: "library" as const,
            action: () => openAlbum(track.releaseId!),
          },
        ]
      : []),
    {
      title: "Remove from queue",
      icon: "close",
      disabled: position === current,
      action: () => void run(() => changeQueue(() => queue.remove(position))),
    },
  ];
  const locked = state.busy || !state.loaded;
  const { repeatMode, shuffle, items } = state.queue;
  const nextRepeatMode = repeatMode === "off" ? "all" : repeatMode === "all" ? "one" : "off";
  const controls = (
    <View style={{ paddingBottom: 12 }}>
      <View style={[styles.row, { gap: 4 }]}>
        <Button
          primary
          icon="play"
          title="Play"
          label="Play queue"
          disabled={locked}
          action={() => void run(() => play())}
        />
        <IconButton
          icon="shuffle"
          label={shuffle ? "Shuffle on" : "Shuffle off"}
          active={shuffle}
          disabled={locked}
          action={() => void run(() => changeQueue(() => queue.setShuffle(!shuffle)))}
        />
        <IconButton
          icon={repeatMode === "one" ? "repeatOne" : "repeat"}
          label={`Repeat ${repeatMode}`}
          active={repeatMode !== "off"}
          disabled={locked}
          action={() => void run(() => changeQueue(() => queue.setRepeat(nextRepeatMode)))}
        />
        <IconButton
          icon="trash"
          label="Clear queue"
          disabled={locked}
          action={() =>
            void run(async () => {
              await stopMusic();
              await queue.clear();
              onCleared();
            })
          }
        />
        <MusicLyrics api={api} run={run} />
      </View>
      <Text style={styles.muted}>
        {current + 1} / {items.length}
      </Text>
    </View>
  );
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      accessibilityLabel="Queued tracks"
      data={listed.tracks}
      keyExtractor={(track, index) => `${listed.start + index}:${track.id}`}
      ListHeaderComponent={
        <>
          {!!error && <ErrorNotice message={error} />}
          {items.length > 0 && controls}
          {state.loaded && items.length === 0 && <EmptyCatalog title="Your queue is empty" />}
        </>
      }
      onEndReached={() => void run(() => listing.more())}
      onEndReachedThreshold={1}
      renderItem={({ item: track, index }) => {
        const position = listed.start + index;
        return (
          <MusicTrackRow
            title={track.title}
            detail={trackByline(track)}
            playing={position === current}
            disabled={state.busy}
            play={() => playAt(position)}
            entries={() => entries(track, position)}
          />
        );
      }}
    />
  );
}
