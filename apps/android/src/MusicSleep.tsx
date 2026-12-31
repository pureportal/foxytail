import { useState } from "react";
import { ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./ThemedText";
import { sleepMinutes, sleepTime } from "@foxytail/features";
import { Button, IconButton, useStyles } from "./controls";
import Media from "./specs/NativeMedia";
import { ThemedModal } from "./ThemedModal";
import type { MusicSnapshot } from "./playbackSnapshot";

const layout = StyleSheet.create({
  remaining: { position: "absolute", top: "78%", left: -12, right: -12, alignItems: "center" },
  time: { fontSize: 10, lineHeight: 12, fontVariant: ["tabular-nums"] },
});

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
  const remaining = playback?.sleep.minutes ? sleepTime(playback.sleep.remaining_ms) : null;
  return (
    <>
      <View>
        <IconButton
          icon="clock"
          label={remaining ? `Sleep timer, ${remaining} left` : "Sleep timer"}
          active={remaining !== null}
          disabled={!playback}
          action={() => setVisible(true)}
        />
        {remaining && (
          <View
            pointerEvents="none"
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={layout.remaining}
          >
            <Text numberOfLines={1} style={[styles.muted, layout.time]}>
              {remaining}
            </Text>
          </View>
        )}
      </View>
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
    </>
  );
}
