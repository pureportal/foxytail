import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { heroTextShadow } from "./MediaPoster";
import { usePalette } from "./palette";

const collapsedLines = Platform.isTV ? 4 : 6;

export function OverviewText({ text }: { text: string }) {
  const palette = usePalette();
  const { theme } = useTheme();
  const [measured, setMeasured] = useState({ text: "", lines: 0 });
  const [expanded, setExpanded] = useState(false);
  const [focused, setFocused] = useState(false);
  const known = measured.text === text;
  const expandable = known && measured.lines > collapsedLines;
  const appearance = {
    color: palette.text,
    opacity: 0.9,
    ...heroTextShadow(palette),
  };
  return (
    <View>
      {!known && (
        <Text
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          onTextLayout={(event) => setMeasured({ text, lines: event.nativeEvent.lines.length })}
          style={[appearance, { position: "absolute", left: 0, right: 0, opacity: 0 }]}
        >
          {text}
        </Text>
      )}
      <Pressable
        accessibilityLabel={text}
        accessibilityState={expandable ? { expanded } : undefined}
        disabled={!expandable}
        focusable={expandable}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => setExpanded((value) => !value)}
        style={{
          borderRadius: themeMetrics(theme).radius,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: 6,
        }}
      >
        <Text numberOfLines={expanded ? undefined : collapsedLines} style={appearance}>
          {text}
        </Text>
      </Pressable>
    </View>
  );
}
