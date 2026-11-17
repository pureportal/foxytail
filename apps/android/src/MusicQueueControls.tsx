import { Text } from "./ThemedText";
import { useEffect, useState, useSyncExternalStore } from "react";
import { AppState, ScrollView, View } from "react-native";
import { ApiError, type Api } from "@foxytail/sdk";
import { message, type MusicQueue } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import { MusicLyrics } from "./MusicLyrics";
import { nativePlaybackId } from "./playbackSnapshot";
import Media from "./specs/NativeMedia";

export function MusicQueueControls({
  api,
  run,
  play,
  queue,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items?: string[], position?: number) => Promise<void>;
  queue: MusicQueue;
}) {
  const styles = useStyles();
  const state = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [error, setError] = useState("");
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
  return (
    <ScrollView contentContainerStyle={styles.form}>
      {!!error && (
        <Text accessibilityRole="alert" style={styles.text}>
          {error}
        </Text>
      )}
      <MusicLyrics api={api} run={run} />
      {!!state.queue.items.length && (
        <Text style={styles.text}>
          {state.queue.position + 1} / {state.queue.items.length}
        </Text>
      )}
      <View style={styles.row}>
        <Button
          title="Play queue"
          disabled={state.busy || !state.queue.items.length}
          action={() => void run(() => play())}
        />
        <Button
          destructive
          title="Clear queue"
          disabled={state.busy || !state.queue.items.length}
          action={() =>
            void run(async () => {
              await stopMusic();
              await queue.clear();
            })
          }
        />
        <Button
          title="Refresh queue"
          disabled={state.busy}
          action={() =>
            void run(async () => {
              await queue.restore();
              setError("");
            })
          }
        />
        <Button title="Stop music" action={() => void run(stopMusic)} />
      </View>
      <View style={styles.row}>
        {(["off", "all", "one"] as const).map((mode) => (
          <Button
            key={mode}
            title={`Repeat ${mode}`}
            selected={state.queue.repeat_mode === mode}
            disabled={state.busy || !state.loaded}
            action={() => void run(() => changeQueue(() => queue.setRepeat(mode)))}
          />
        ))}
        <Button
          title="Shuffle"
          selected={state.queue.shuffle}
          disabled={state.busy || !state.loaded}
          action={() =>
            void run(() => changeQueue(() => queue.setShuffle(!queue.getSnapshot().queue.shuffle)))
          }
        />
      </View>
    </ScrollView>
  );
}
