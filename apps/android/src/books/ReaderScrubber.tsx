import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, TVFocusGuideView, View, useTVEventHandler } from "react-native";
import { usePalette } from "../palette";
import { Text } from "../ThemedText";
import { textStyles } from "../typography";

export function ReaderScrubber({
  fraction,
  position,
  timeLeft,
  step,
  seek,
}: {
  fraction: number;
  position: string;
  timeLeft: string | null;
  step: number;
  seek: (fraction: number) => void;
}) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const [width, setWidth] = useState(1);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const shown = pending ?? fraction;
  const commit = (value: number) => {
    clearTimeout(timer.current);
    seek(value);
    setPending(null);
  };
  const nudge = (delta: number) => {
    const value = Math.min(1, Math.max(0, (pending ?? fraction) + delta));
    setPending(value);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => commit(value), 600);
  };
  useTVEventHandler((event) => {
    if (!focused) return;
    if (event.eventType === "left") nudge(-step);
    else if (event.eventType === "right") nudge(step);
  });
  const at = (x: number) => Math.min(1, Math.max(0, x / width));
  const trackStyle = { height: Platform.isTV ? 28 : 36, justifyContent: "center" } as const;
  const track = (
    <>
      <View
        style={{
          height: focused ? 6 : 4,
          borderRadius: 3,
          backgroundColor: palette.hairlineStrong,
          overflow: "hidden",
        }}
      >
        <View
          style={{
            width: `${shown * 100}%`,
            height: "100%",
            backgroundColor: palette.accent,
          }}
        />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: `${shown * 100}%`,
          width: focused ? 18 : 14,
          height: focused ? 18 : 14,
          marginLeft: focused ? -9 : -7,
          borderRadius: 9,
          backgroundColor: focused ? palette.text : palette.accent,
        }}
      />
    </>
  );
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
      <Text style={[textStyles.small, { color: palette.muted, minWidth: 64 }]}>{position}</Text>
      {Platform.isTV ? (
        <TVFocusGuideView trapFocusLeft trapFocusRight style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="adjustable"
            accessibilityLabel="Position"
            accessibilityValue={{ min: 0, max: 100, now: Math.round(shown * 100) }}
            hasTVPreferredFocus
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onPress={() => pending !== null && commit(pending)}
            style={trackStyle}
          >
            {track}
          </Pressable>
        </TVFocusGuideView>
      ) : (
        <View
          accessibilityRole="adjustable"
          accessibilityLabel="Position"
          accessibilityValue={{ min: 0, max: 100, now: Math.round(shown * 100) }}
          pointerEvents="box-only"
          onLayout={(event) => setWidth(Math.max(1, event.nativeEvent.layout.width))}
          onStartShouldSetResponder={() => true}
          onResponderGrant={(event) => setPending(at(event.nativeEvent.locationX))}
          onResponderMove={(event) => setPending(at(event.nativeEvent.locationX))}
          onResponderRelease={(event) => commit(at(event.nativeEvent.locationX))}
          style={[trackStyle, { flex: 1 }]}
        >
          {track}
        </View>
      )}
      <Text style={[textStyles.small, { color: palette.muted, minWidth: 44, textAlign: "right" }]}>
        {pending === null && timeLeft
          ? `${Math.round(shown * 100)}% · ${timeLeft}`
          : `${Math.round(shown * 100)}%`}
      </Text>
    </View>
  );
}
