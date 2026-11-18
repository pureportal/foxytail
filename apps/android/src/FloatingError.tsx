import { useEffect, useRef } from "react";
import { Pressable, type StyleProp, type ViewStyle } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const visibleFor = 6_000;

export function FloatingError({
  message,
  dismiss,
  style,
}: {
  message: string;
  dismiss: () => void;
  style?: StyleProp<ViewStyle>;
}) {
  const palette = usePalette();
  const { theme } = useTheme();
  const dismissed = useRef(dismiss);
  dismissed.current = dismiss;
  useEffect(() => {
    const timer = setTimeout(() => dismissed.current(), visibleFor);
    return () => clearTimeout(timer);
  }, [message]);
  return (
    <Pressable
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      focusable={false}
      onPress={dismiss}
      style={[
        {
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          zIndex: 20,
          elevation: 8,
          paddingVertical: 10,
          paddingHorizontal: 14,
          borderRadius: themeMetrics(theme).radius,
          borderWidth: 1,
          borderColor: `${palette.danger}66`,
          backgroundColor: palette.raised,
        },
        style,
      ]}
    >
      <Text style={[textStyles.small, { color: palette.danger, fontWeight: "600" }]}>
        {message}
      </Text>
    </Pressable>
  );
}
