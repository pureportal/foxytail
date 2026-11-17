import { Platform, View } from "react-native";
import { usePalette } from "../../palette";

export function UsageBar({
  value,
  label,
  target = null,
  levels = false,
}: {
  value: number;
  label: string;
  target?: number | null;
  levels?: boolean;
}) {
  const palette = usePalette();
  const color =
    levels && value >= 0.92
      ? palette.danger
      : levels && value >= 0.8
        ? palette.warning
        : palette.accent;
  return (
    <View
      accessible={!Platform.isTV}
      accessibilityRole="progressbar"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(value * 100) }}
      style={{ height: 6, borderRadius: 3, backgroundColor: palette.hairlineStrong }}
    >
      <View
        style={{
          width: `${value * 100}%`,
          height: "100%",
          borderRadius: 3,
          backgroundColor: color,
        }}
      />
      {target !== null && (
        <View
          style={{
            position: "absolute",
            left: `${target * 100}%`,
            top: -3,
            bottom: -3,
            width: 2,
            backgroundColor: palette.text,
          }}
        />
      )}
    </View>
  );
}
