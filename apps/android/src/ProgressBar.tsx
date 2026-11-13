import { View } from "react-native";
import { usePalette } from "./palette";

export function ProgressBar({
  value,
  width,
  muted = false,
}: {
  value: number;
  width?: number;
  muted?: boolean;
}) {
  const palette = usePalette();
  return (
    <View
      style={{ width: width ?? "100%", height: 4, borderRadius: 2, backgroundColor: palette.scrim }}
    >
      <View
        style={{
          width: `${Math.min(1, Math.max(0, value)) * 100}%`,
          height: "100%",
          borderRadius: 2,
          backgroundColor: muted ? palette.muted : palette.accent,
        }}
      />
    </View>
  );
}
