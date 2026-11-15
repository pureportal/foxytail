import { useState } from "react";
import { Platform, Pressable, View, useWindowDimensions } from "react-native";
import { themeMetrics, type Theme } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";

export function ThemePreset({ preset }: { preset: Theme }) {
  const { theme, pending, update } = useTheme();
  const { width } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  const metrics = themeMetrics(theme);
  const selected =
    theme.name === preset.name &&
    theme.mode === preset.mode &&
    JSON.stringify(theme.colors) === JSON.stringify(preset.colors);
  return (
    <View style={{ width: width >= 720 ? "25%" : "50%", padding: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={preset.name}
        accessibilityState={{ selected, disabled: pending && !Platform.isTV, busy: pending }}
        disabled={pending && !Platform.isTV}
        onPress={() =>
          void update((current) => ({
            ...current,
            name: preset.name,
            mode: preset.mode,
            colors: preset.colors,
          }))
        }
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          padding: 7,
          gap: 8,
          borderWidth: 2,
          borderRadius: metrics.radius,
          borderColor: focused
            ? theme.colors.text
            : selected
              ? theme.colors.accent
              : theme.colors.border,
          backgroundColor: selected ? theme.colors.raised : theme.colors.surface,
          opacity: pending ? 0.5 : pressed ? 0.8 : 1,
        })}
      >
        <View
          importantForAccessibility="no-hide-descendants"
          style={{
            height: Platform.isTV ? 80 : 58,
            flexDirection: "row",
            backgroundColor: preset.colors.background,
            borderRadius: metrics.radius / 2,
            overflow: "hidden",
          }}
        >
          <View
            style={{
              width: "23%",
              backgroundColor: preset.colors.surface,
              borderTopWidth: 4,
              borderTopColor: preset.colors.accent,
            }}
          />
          <View style={{ flex: 1, flexDirection: "row", padding: 8, gap: 5 }}>
            {[preset.colors.accent, preset.colors.raised, preset.colors.raised].map(
              (color, index) => (
                <View key={index} style={{ flex: 1, backgroundColor: color, borderRadius: 2 }} />
              ),
            )}
          </View>
        </View>
        <Text style={{ textAlign: "center", fontSize: Platform.isTV ? 18 : 14, lineHeight: 22 }}>
          {preset.name}
        </Text>
      </Pressable>
    </View>
  );
}
