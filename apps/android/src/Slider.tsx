import { useState } from "react";
import { View, type GestureResponderEvent } from "react-native";
import { usePalette } from "./palette";

const trackHeight = 6;
const thumbSize = 18;

export function Slider({
  label,
  value,
  max,
  step,
  text,
  commit,
}: {
  label: string;
  value: number;
  max: number;
  step: number;
  text: (value: number) => string;
  commit: (value: number) => void;
}) {
  const palette = usePalette();
  const [width, setWidth] = useState(0);
  const [draft, setDraft] = useState<number | null>(null);
  const shown = draft ?? value;
  const share = max > 0 ? Math.min(1, Math.max(0, shown / max)) : 0;
  const limited = (next: number) => Math.round(Math.min(max, Math.max(0, next)));
  const touched = (event: GestureResponderEvent) =>
    limited(((event.nativeEvent.locationX - thumbSize / 2) / Math.max(1, width - thumbSize)) * max);
  return (
    <View
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max, now: limited(shown), text: text(shown) }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={({ nativeEvent }) =>
        commit(limited(value + (nativeEvent.actionName === "increment" ? step : -step)))
      }
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      onStartShouldSetResponder={() => true}
      onMoveShouldSetResponder={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => setDraft(touched(event))}
      onResponderMove={(event) => setDraft(touched(event))}
      onResponderRelease={(event) => {
        setDraft(null);
        commit(touched(event));
      }}
      onResponderTerminate={() => setDraft(null)}
      style={{ flex: 1, height: 44, justifyContent: "center" }}
    >
      <View
        pointerEvents="none"
        style={{
          height: trackHeight,
          borderRadius: trackHeight / 2,
          backgroundColor: palette.hairlineStrong,
        }}
      >
        <View
          style={{
            width: share * Math.max(0, width - thumbSize) + thumbSize / 2,
            height: "100%",
            borderRadius: trackHeight / 2,
            backgroundColor: palette.accent,
          }}
        />
      </View>
      <View
        pointerEvents="none"
        style={{
          position: "absolute",
          left: share * Math.max(0, width - thumbSize),
          width: thumbSize,
          height: thumbSize,
          borderRadius: thumbSize / 2,
          backgroundColor: palette.accent,
        }}
      />
    </View>
  );
}
