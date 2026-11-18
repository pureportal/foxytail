import { useCallback, useState, type ComponentRef } from "react";
import { Image, Pressable, StyleSheet, View, findNodeHandle } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Icon } from "../Icon";
import { Text } from "../ThemedText";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { AppGlyph } from "./AppGlyph";
import type { LauncherApp } from "./launcherStore";

export type FocusDirection = "up" | "down" | "left" | "right";

export function AppTile({
  app,
  width,
  label = app.label,
  badge,
  checked,
  dimmed = false,
  moving = false,
  focusable = true,
  hold = [],
  preferredFocus = false,
  action,
  focused: onFocused,
}: {
  app: LauncherApp;
  width: number;
  label?: string;
  badge?: number;
  checked?: boolean;
  dimmed?: boolean;
  moving?: boolean;
  focusable?: boolean;
  hold?: readonly FocusDirection[];
  preferredFocus?: boolean;
  action: () => void;
  focused?: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const [failedBanner, setFailedBanner] = useState<string | null>(null);
  const [tag, setTag] = useState<number | undefined>(undefined);
  const measure = useCallback(
    (view: ComponentRef<typeof View> | null) =>
      setTag(view ? (findNodeHandle(view) ?? undefined) : undefined),
    [],
  );
  const held = (direction: FocusDirection) => (hold.includes(direction) ? tag : undefined);
  const banner = app.banner && failedBanner !== app.banner ? app.banner : null;
  return (
    <Pressable
      ref={measure}
      nextFocusUp={held("up")}
      nextFocusDown={held("down")}
      nextFocusLeft={held("left")}
      nextFocusRight={held("right")}
      accessibilityRole={checked === undefined ? "button" : "checkbox"}
      accessibilityLabel={label}
      accessibilityState={checked === undefined ? undefined : { checked }}
      focusable={focusable}
      hasTVPreferredFocus={preferredFocus}
      onFocus={() => {
        setFocused(true);
        onFocused?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={action}
      style={({ pressed }) => [
        { width, gap: 8 },
        dimmed && !focused && styles.dimmed,
        pressed && styles.pressed,
        moving && styles.lifted,
      ]}
    >
      <View
        style={[
          styles.artwork,
          {
            borderRadius: themeMetrics(theme).radius,
            backgroundColor: palette.raised,
            borderColor: palette.hairline,
          },
          (focused || moving) && {
            borderColor: palette.accent,
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: moving ? 3 : 2,
            outlineOffset: 2,
          },
        ]}
      >
        {banner ? (
          <Image
            accessible={false}
            source={{ uri: banner }}
            resizeMode="cover"
            onError={() => setFailedBanner(banner)}
            style={styles.banner}
          />
        ) : (
          <AppGlyph app={app} size={Math.round(width * 0.24)} />
        )}
        {badge !== undefined && !moving && (
          <View style={[styles.badge, { backgroundColor: palette.accent }]}>
            <Text style={[styles.badgeText, { color: palette.onAccent }]}>{badge}</Text>
          </View>
        )}
        {moving && (
          <View style={[styles.moving, { backgroundColor: palette.scrim }]}>
            <View style={styles.flipped}>
              <Icon name="chevronRight" size={28} color={palette.text} />
            </View>
            <Icon name="chevronRight" size={28} color={palette.text} />
          </View>
        )}
      </View>
      <Text
        numberOfLines={1}
        style={[textStyles.label, { color: focused || moving ? palette.text : palette.muted }]}
      >
        {app.label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  artwork: {
    aspectRatio: 16 / 9,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    borderWidth: 1,
  },
  banner: { width: "100%", height: "100%" },
  dimmed: { opacity: 0.45 },
  pressed: { transform: [{ scale: 0.97 }] },
  lifted: { transform: [{ scale: 1.06 }] },
  badge: {
    position: "absolute",
    top: 8,
    right: 8,
    minWidth: 26,
    height: 26,
    paddingHorizontal: 6,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
  },
  badgeText: { fontSize: 13, lineHeight: 16, fontWeight: "700" },
  moving: {
    ...StyleSheet.absoluteFill,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 4,
  },
  flipped: { transform: [{ rotate: "180deg" }] },
});
