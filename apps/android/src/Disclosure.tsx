import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Icon } from "./Icon";
import { usePalette } from "./palette";
import { useTheme } from "./ThemeProvider";

export function Disclosure({
  label,
  summary,
  children,
  initiallyOpen = false,
}: {
  label: string;
  summary: ReactNode;
  children: ReactNode;
  initiallyOpen?: boolean;
}) {
  const palette = usePalette();
  const { theme } = useTheme();
  const [open, setOpen] = useState(initiallyOpen);
  const [focused, setFocused] = useState(false);
  const radius = themeMetrics(theme).radius;
  return (
    <View
      style={{
        borderRadius: radius,
        borderWidth: 1,
        borderColor: palette.hairline,
        backgroundColor: palette.surface,
      }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ expanded: open }}
        onPress={() => setOpen((value) => !value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          padding: 10,
          borderRadius: radius,
          backgroundColor: focused || pressed ? palette.surfaceHover : "transparent",
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
        })}
      >
        {summary}
        <View style={{ transform: [{ rotate: open ? "90deg" : "0deg" }] }}>
          <Icon name="chevronRight" size={14} color={palette.muted} />
        </View>
      </Pressable>
      {open && <View style={{ gap: 6, paddingHorizontal: 12, paddingBottom: 12 }}>{children}</View>}
    </View>
  );
}
