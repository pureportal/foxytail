import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { accentChoices } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";

export function AccentSwatches() {
  const { theme, pending, update } = useTheme();
  const [focused, setFocused] = useState<string | null>(null);
  const size = Platform.isTV ? 40 : 44;
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ fontWeight: "600" }}>Accent</Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {accentChoices(theme.colors).map((accent) => {
          const selected = theme.colors.accent === accent;
          return (
            <Pressable
              key={accent}
              accessibilityRole="button"
              accessibilityLabel={accent}
              accessibilityState={{ selected, disabled: pending && !Platform.isTV }}
              disabled={pending && !Platform.isTV}
              onFocus={() => setFocused(accent)}
              onBlur={() => setFocused(null)}
              onPress={() =>
                void update((current) => ({ ...current, colors: { ...current.colors, accent } }))
              }
              style={{
                width: size,
                height: size,
                borderRadius: size / 2,
                backgroundColor: accent,
                borderWidth: 3,
                borderColor:
                  focused === accent
                    ? theme.colors.text
                    : selected
                      ? theme.colors.background
                      : "transparent",
                transform: [{ scale: selected ? 1.08 : 1 }],
              }}
            />
          );
        })}
      </View>
    </View>
  );
}
