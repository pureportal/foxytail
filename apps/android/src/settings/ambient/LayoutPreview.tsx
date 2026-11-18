import { ambientZones, segmentBounds, type AmbientController } from "@foxytail/features";
import { View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { useTheme } from "../../ThemeProvider";
import { usePalette } from "../../palette";

const detailedLimit = 600;

export function LayoutPreview({
  controller,
  selected,
}: {
  controller: AmbientController;
  selected: number;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const zones = ambientZones(controller);
  const active = controller.segments[selected];
  const detailed = controller.ledCount <= detailedLimit;
  return (
    <View
      accessible={false}
      style={{
        width: "100%",
        aspectRatio: 16 / 9,
        borderRadius: themeMetrics(theme).radius,
        borderWidth: 1,
        borderColor: palette.hairlineStrong,
        backgroundColor: palette.field,
        overflow: "hidden",
      }}
    >
      {detailed &&
        Array.from({ length: controller.ledCount }, (_, led) => {
          const [x, y, width, height] = zones.slice(led * 4, led * 4 + 4) as [
            number,
            number,
            number,
            number,
          ];
          if (!width) return null;
          const inside = active && led >= active.start && led < active.start + active.count;
          return (
            <View
              key={led}
              style={{
                position: "absolute",
                left: `${x * 100}%`,
                top: `${y * 100}%`,
                width: `${width * 100}%`,
                height: `${height * 100}%`,
                borderWidth: 0.5,
                borderColor: palette.surface,
                backgroundColor: !inside
                  ? palette.hairlineStrong
                  : led === active.start
                    ? palette.danger
                    : palette.accent,
              }}
            />
          );
        })}
      {!detailed &&
        controller.segments.map((segment, index) => {
          const box = segmentBounds(segment);
          return (
            <View
              key={index}
              style={{
                position: "absolute",
                left: `${box[0]}%`,
                top: `${box[1]}%`,
                width: `${box[2]}%`,
                height: `${box[3]}%`,
                backgroundColor: index === selected ? palette.accent : palette.hairlineStrong,
              }}
            />
          );
        })}
    </View>
  );
}
