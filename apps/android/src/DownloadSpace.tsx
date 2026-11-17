import { View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { downloadSpaceForecast, type SpaceForecast } from "@foxytail/features";
import type { components } from "@foxytail/contracts";
import { Text } from "./ThemedText";
import { usePalette, type Palette } from "./palette";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

type Segment = SpaceForecast["segments"][number];

function segmentColor(palette: Palette, key: Segment["key"]) {
  switch (key) {
    case "used":
      return `${palette.text}4d`;
    case "planned":
      return palette.accent;
    case "buffer":
      return palette.warning;
    case "spare":
      return `${palette.success}88`;
  }
}

export function DownloadSpace({ space }: { space: components["schemas"]["DownloadSpace"] }) {
  const palette = usePalette();
  const { theme } = useTheme();
  const forecast = downloadSpaceForecast(space);
  const tone = forecast.short ? palette.warning : palette.success;
  return (
    <View
      accessibilityLabel="Download disk"
      style={{
        gap: 10,
        padding: themeMetrics(theme).padding,
        marginVertical: 6,
        borderRadius: themeMetrics(theme).panelRadius,
        borderWidth: 1,
        borderColor: forecast.short ? `${palette.warning}73` : palette.hairline,
        backgroundColor: forecast.short ? `${palette.warning}0d` : palette.surface,
      }}
    >
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
        <Text style={[textStyles.section, { flex: 1, color: palette.text }]}>
          {forecast.spare} spare
        </Text>
        {forecast.fit && (
          <Text
            style={[
              textStyles.small,
              {
                color: tone,
                fontWeight: "700",
                paddingHorizontal: 10,
                paddingVertical: 2,
                borderRadius: 999,
                backgroundColor: `${tone}24`,
              },
            ]}
          >
            {forecast.fit}
          </Text>
        )}
      </View>
      <View
        accessible
        accessibilityLabel={forecast.segments
          .map((segment) => `${segment.label} ${segment.size}`)
          .join(", ")}
        style={{
          flexDirection: "row",
          gap: 2,
          height: 10,
          borderRadius: 5,
          overflow: "hidden",
          backgroundColor: palette.hairline,
        }}
      >
        {forecast.segments
          .filter((segment) => segment.share > 0)
          .map((segment) => (
            <View
              key={segment.key}
              style={{
                flexGrow: segment.share,
                flexBasis: 0,
                minWidth: 4,
                backgroundColor: segmentColor(palette, segment.key),
              }}
            />
          ))}
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 14 }}>
        {forecast.segments.map((segment) => (
          <View key={segment.key} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: 9,
                backgroundColor: segmentColor(palette, segment.key),
              }}
            />
            <Text style={[textStyles.small, { color: palette.muted }]}>
              {segment.label}{" "}
              <Text style={{ color: palette.text, fontWeight: "600" }}>{segment.size}</Text>
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}
