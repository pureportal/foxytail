import { Text } from "./ThemedText";
import { useState } from "react";
import { ScrollView, View } from "react-native";
import { sleepMinutes, sleepTime } from "@foxytail/features";
import { Button, useStyles } from "./controls";
import Media from "./specs/NativeMedia";
import { ThemedModal } from "./ThemedModal";
import type { MusicSnapshot } from "./playbackSnapshot";

export function MusicSleep({
  playback,
  run,
  refresh,
}: {
  playback: MusicSnapshot | null;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
}) {
  const styles = useStyles();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const select = async (minutes: number) => {
    if (!playback || busy) return;
    setBusy(true);
    try {
      await Media.setMusicSleepTimer(playback.id, minutes);
      setVisible(false);
      await refresh();
    } finally {
      setBusy(false);
    }
  };
  return (
    <View>
      <Button title="Sleep timer" disabled={!playback} action={() => setVisible(true)} />
      {!!playback?.sleep.minutes && (
        <Text style={styles.text}>Pauses in {sleepTime(playback.sleep.remaining_ms)}</Text>
      )}
      {visible && playback && (
        <ThemedModal title="Sleep timer" close={() => setVisible(false)}>
          <ScrollView style={{ flexGrow: 0 }}>
            {[0, ...sleepMinutes].map((minutes) => (
              <Button
                key={minutes}
                title={minutes ? `${minutes} ${minutes === 1 ? "minute" : "minutes"}` : "Off"}
                selected={minutes === playback.sleep.minutes}
                preferredFocus={minutes === playback.sleep.minutes}
                disabled={busy}
                action={() => void run(() => select(minutes))}
              />
            ))}
          </ScrollView>
        </ThemedModal>
      )}
    </View>
  );
}
