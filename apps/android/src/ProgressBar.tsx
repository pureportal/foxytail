import { View } from "react-native";
import { usePalette } from "./palette";

const overlayTrack = "rgba(255,255,255,0.22)";

export function ProgressBar({
  value,
  width,
  muted = false,
  overlay = false,
}: {
  value: number;
  width?: number;
  muted?: boolean;
  overlay?: boolean;
}) {
  const palette = usePalette();
  return (
    <View
      style={{
        width: width ?? "100%",
        height: 4,
        borderRadius: 2,
        overflow: "hidden",
        backgroundColor: overlay ? overlayTrack : palette.scrim,
      }}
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

export function ArtworkProgress({ value }: { value: number }) {
  return (
    <View style={{ position: "absolute", left: 10, right: 10, bottom: 10 }}>
      <ProgressBar value={value} overlay />
    </View>
  );
}
