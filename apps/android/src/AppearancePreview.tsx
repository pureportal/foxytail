import { View } from "react-native";
import { accentText, themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";

const posters = ["Northern Lights", "Nightfall", "Quiet Hours"];

export function AppearancePreview() {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const top = theme.layout.navigation === "top";
  return (
    <View
      importantForAccessibility="no-hide-descendants"
      style={{
        flexDirection: top ? "column" : "row",
        overflow: "hidden",
        borderWidth: 1,
        borderColor: palette.hairlineStrong,
        borderRadius: metrics.panelRadius,
        backgroundColor: palette.background,
        marginVertical: 8,
      }}
    >
      <View
        style={{
          flexDirection: top ? "row" : "column",
          gap: 4,
          padding: 8,
          backgroundColor: palette.surface,
        }}
      >
        {["Home", "Movies", "Series"].map((name, index) => (
          <Text
            key={name}
            style={{
              paddingHorizontal: 8,
              paddingVertical: 4,
              borderRadius: metrics.radius,
              fontSize: 12,
              lineHeight: 16,
              fontWeight: "600",
              color: index === 1 ? palette.text : palette.muted,
              backgroundColor: index === 1 ? palette.accentSoft : "transparent",
            }}
          >
            {name}
          </Text>
        ))}
      </View>
      <View style={{ flex: 1, gap: metrics.gap / 2, padding: metrics.padding / 2 }}>
        <View
          style={{
            gap: 4,
            padding: metrics.padding / 2,
            borderRadius: metrics.panelRadius,
            backgroundColor: theme.layout.backdrops ? palette.accentSoft : palette.surface,
          }}
        >
          <Text style={{ fontSize: 16, lineHeight: 21, fontWeight: "700" }}>
            The Long Journey Home
          </Text>
          <Text style={{ fontSize: 12, lineHeight: 16, color: palette.muted }}>
            2025 · Adventure
          </Text>
          <View
            style={{
              alignSelf: "flex-start",
              paddingHorizontal: 12,
              paddingVertical: 5,
              borderRadius: metrics.radius,
              backgroundColor: palette.accent,
            }}
          >
            <Text
              style={{
                fontSize: 12,
                lineHeight: 16,
                fontWeight: "700",
                color: accentText(palette.accent),
              }}
            >
              Resume
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: metrics.gap / 2 }}>
          {posters.map((title) => (
            <View key={title} style={{ width: metrics.posterWidth * 0.42, gap: 3 }}>
              <View
                style={{
                  aspectRatio: 2 / 3,
                  borderRadius: metrics.radius,
                  backgroundColor: palette.raised,
                }}
              />
              <Text numberOfLines={1} style={{ fontSize: 11, lineHeight: 14, fontWeight: "600" }}>
                {title}
              </Text>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}
