import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { themeMetrics } from "@foxytail/design";
import { artworkFill } from "./ArtworkImage";
import { DiscoverImage } from "./DiscoverImage";
import { useActionMenu, type MenuEntry } from "./ActionMenu";
import { Icon, type IconName } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export function PosterEntry({
  api,
  poster,
  icon,
  title,
  detail,
  marked = false,
  open,
  menu: entries,
  children,
}: {
  api: Api;
  poster: string | null | undefined;
  icon: IconName;
  title: string;
  detail?: string;
  marked?: boolean;
  open?: () => void;
  menu?: () => MenuEntry[];
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const [focused, setFocused] = useState(false);
  const { pressProps, menu } = useActionMenu(title, entries);
  return (
    <>
      <Pressable
        {...pressProps}
        accessibilityRole={open ? "button" : undefined}
        accessibilityLabel={[title, detail].filter(Boolean).join(", ")}
        disabled={!open}
        onPress={open}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          flex: 1,
          flexDirection: "row",
          alignItems: "center",
          gap: 14,
          padding: 8,
          borderRadius: metrics.radius,
          backgroundColor: focused || pressed ? palette.surfaceHover : undefined,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: -2,
        })}
      >
        <View
          style={{
            width: 44,
            height: 66,
            borderRadius: metrics.radius,
            overflow: "hidden",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: palette.raised,
          }}
        >
          <Icon name={icon} size={18} color={palette.muted} />
          {poster && <DiscoverImage api={api} file={poster} size="w185" style={artworkFill} />}
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text numberOfLines={1} style={[textStyles.label, { color: palette.text }]}>
            {title}
          </Text>
          {detail && (
            <Text numberOfLines={2} style={[textStyles.small, { color: palette.muted }]}>
              {detail}
            </Text>
          )}
          {children}
        </View>
        {marked && (
          <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: palette.accent }} />
        )}
      </Pressable>
      {menu}
    </>
  );
}
