import { useState, type ReactNode } from "react";
import { Platform, Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { useActionMenu, type MenuEntry } from "./ActionMenu";
import { IconButton } from "./controls";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export function MusicTrackRow({
  title,
  number,
  detail,
  duration,
  playing = false,
  disabled,
  play,
  entries,
  children,
}: {
  title: string;
  number?: string;
  detail: string;
  duration?: string | null;
  playing?: boolean;
  disabled: boolean;
  play: () => void;
  entries: () => MenuEntry[];
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { open, pressProps, menu } = useActionMenu(title, entries);
  const highlight = playing ? palette.accent : palette.text;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[playing ? "Playing" : "Play", title, detail]
          .filter(Boolean)
          .join(", ")}
        accessibilityState={{ disabled, selected: playing }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => {
          if (!disabled) play();
        }}
        {...pressProps}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          minHeight: 60,
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderRadius: themeMetrics(theme).radius,
          backgroundColor:
            focused || pressed ? palette.surfaceHover : playing ? palette.surface : undefined,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: -2,
        })}
      >
        <View style={{ width: 28, alignItems: "center" }}>
          {number && !playing && !focused ? (
            <Text style={[textStyles.small, { color: palette.muted }]}>{number}</Text>
          ) : (
            <Icon
              name={playing ? "volume" : "play"}
              size={18}
              color={playing || focused ? palette.accent : palette.muted}
            />
          )}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={[textStyles.label, { color: highlight }]}>
            {title}
          </Text>
          {detail !== "" && (
            <Text numberOfLines={2} style={[textStyles.small, { color: palette.muted }]}>
              {detail}
            </Text>
          )}
        </View>
        {duration && <Text style={[textStyles.small, { color: palette.muted }]}>{duration}</Text>}
      </Pressable>
      {children}
      {!Platform.isTV && open && (
        <IconButton icon="ellipsis" label={`More for ${title}`} action={open} />
      )}
      {menu}
    </View>
  );
}
