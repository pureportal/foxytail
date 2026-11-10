import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useMemo, useState, type ReactNode } from "react";
import { useTheme } from "./ThemeProvider";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  TVFocusGuideView,
  View,
  useWindowDimensions,
} from "react-native";
import { Icon, type IconName } from "./Icon";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const destinations = [
  ["library", "Library", "home", "primary"],
  ["movies", "Movies", "movies", "primary"],
  ["series", "Series", "series", "primary"],
  ["discover", "Discover", "discover", "primary"],
  ["music", "Music", "music", "secondary"],
  ["books", "Books", "book", "secondary"],
  ["collections", "Collections", "collections", "secondary"],
  ["offline", "Offline", "offline", "secondary"],
  ["requests", "Requests", "requests", "secondary"],
  ["downloads", "Downloads", "download", "secondary"],
  ["settings", "Settings", "settings", "settings"],
] as const satisfies ReadonlyArray<
  readonly [string, string, IconName, "primary" | "secondary" | "settings"]
>;

export type NativeTab = (typeof destinations)[number][0];

function Destination({
  label,
  icon,
  selected,
  action,
  width,
}: {
  label: string;
  icon: IconName;
  selected: boolean;
  action: () => void;
  width?: number;
}) {
  const styles = useNavigationStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hasTVPreferredFocus={Platform.isTV && selected}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={action}
      style={({ pressed }) => [
        styles.destination,
        width !== undefined && { width },
        selected && styles.selected,
        focused && styles.focused,
        pressed && styles.pressed,
      ]}
    >
      {width === undefined && (
        <>
          {selected && <View style={styles.indicator} />}
          <Icon name={icon} size={20} color={selected ? palette.accent : palette.muted} />
        </>
      )}
      <Text
        numberOfLines={1}
        style={[
          styles.label,
          width !== undefined && styles.tabLabel,
          (selected || focused) && { color: palette.text },
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

export function AppHeader({ children }: { children?: ReactNode }) {
  const styles = useNavigationStyles();
  return (
    <View style={styles.header}>
      <Image
        source={require("./assets/foxytail.png")}
        accessibilityLabel="Foxytail"
        accessible={!Platform.isTV}
        resizeMode="contain"
        style={styles.brand}
      />
      <View style={styles.actions}>{children}</View>
    </View>
  );
}

export function Navigation({
  sidebar,
  tab,
  admin,
  child,
  select,
}: {
  sidebar: boolean;
  tab: NativeTab;
  admin: boolean;
  child: boolean;
  select: (tab: NativeTab) => void;
}) {
  const styles = useNavigationStyles();
  const { width, fontScale } = useWindowDimensions();
  const [available, setAvailable] = useState(width - 48);
  const visible = destinations.filter(
    ([value]) =>
      (value !== "downloads" || admin) &&
      ((value !== "requests" && value !== "discover") || !child),
  );
  if (sidebar) {
    const group = (name: (typeof destinations)[number][3]) =>
      visible
        .filter((destination) => destination[3] === name)
        .map(([value, label, icon]) => (
          <Destination
            key={value}
            label={label}
            icon={icon}
            selected={tab === value}
            action={() => select(value)}
          />
        ));
    return (
      <TVFocusGuideView
        accessibilityRole="tablist"
        autoFocus={Platform.isTV}
        trapFocusDown={Platform.isTV}
        trapFocusLeft={Platform.isTV}
        style={styles.sidebar}
      >
        {group("primary")}
        <View style={styles.divider} />
        {group("secondary")}
        <View style={styles.spacer} />
        {group("settings")}
      </TVFocusGuideView>
    );
  }
  const columns = Platform.isTV
    ? visible.length
    : Math.min(4, Math.max(1, Math.floor((available + 6) / (84 * fontScale + 6))));
  const buttonWidth = (available - (columns - 1) * 6) / columns;
  return (
    <TVFocusGuideView
      accessibilityRole="tablist"
      autoFocus={Platform.isTV}
      trapFocusLeft={Platform.isTV}
      trapFocusRight={Platform.isTV}
      style={styles.tabs}
      onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
    >
      {visible.map(([value, label, icon]) => (
        <Destination
          key={value}
          label={label}
          icon={icon}
          selected={tab === value}
          width={buttonWidth}
          action={() => select(value)}
        />
      ))}
    </TVFocusGuideView>
  );
}

function useNavigationStyles() {
  const { theme } = useTheme();
  const palette = usePalette();
  return useMemo(() => {
    const metrics = themeMetrics(theme);
    return StyleSheet.create({
      header: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        minHeight: Platform.isTV ? 52 : 56,
        paddingBottom: 8,
        marginBottom: 8,
        borderBottomWidth: 1,
        borderBottomColor: palette.hairline,
      },
      brand: {
        width: Platform.isTV ? 116 : 128,
        height: Platform.isTV ? 29 : 32,
        tintColor: theme.mode === "light" ? theme.colors.text : undefined,
      },
      actions: { flexDirection: "row", alignItems: "center", gap: 4 },
      sidebar: {
        width: Platform.isTV ? 196 : 220,
        paddingLeft: 10,
        paddingTop: 4,
        gap: 2,
      },
      tabs: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
      divider: {
        height: 1,
        marginVertical: 10,
        marginHorizontal: 12,
        backgroundColor: palette.hairline,
      },
      spacer: { flex: 1 },
      destination: {
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        minHeight: Platform.isTV ? 40 : 44,
        paddingHorizontal: 12,
        borderRadius: metrics.radius,
        borderWidth: 1,
        borderColor: "transparent",
      },
      selected: {
        backgroundColor: palette.hairline,
        backgroundImage: `linear-gradient(90deg, ${palette.accentTint}, ${palette.clear} 85%)`,
        borderColor: palette.accentTint,
      },
      focused: {
        backgroundColor: palette.hairlineStrong,
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: 2,
        outlineOffset: 1,
      },
      pressed: { transform: [{ scale: 0.98 }] },
      indicator: {
        position: "absolute",
        left: -10,
        top: 9,
        bottom: 9,
        width: 3,
        borderRadius: 2,
        backgroundColor: palette.accent,
        boxShadow: `0 0 12px ${palette.accentGlow}`,
      },
      label: { ...textStyles.label, color: palette.muted, flexShrink: 1 },
      tabLabel: { flexGrow: 1, textAlign: "center" },
    });
  }, [theme, palette]);
}
