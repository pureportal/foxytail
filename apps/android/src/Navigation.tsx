import { themeMetrics } from "@foxytail/design";
import { Text } from "./ThemedText";
import { useMemo } from "react";
import { useTheme } from "./ThemeProvider";
import { useState } from "react";
import {
  Image,
  Platform,
  Pressable,
  StyleSheet,
  TVFocusGuideView,
  View,
  useWindowDimensions,
} from "react-native";

const destinations = [
  ["library", "Library"],
  ["movies", "Movies"],
  ["collections", "Collections"],
  ["offline", "Offline"],
  ["requests", "Requests"],
  ["downloads", "Downloads"],
  ["series", "Series"],
  ["music", "Music"],
  ["books", "Books"],
  ["settings", "Settings"],
] as const;

export type NativeTab = (typeof destinations)[number][0];

function NavigationButton({
  label,
  selected,
  action,
  width,
}: {
  label: string;
  selected?: boolean;
  action: () => void;
  width?: number;
}) {
  const styles = useNavigationStyles();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole={width === undefined ? "button" : "tab"}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hasTVPreferredFocus={Platform.isTV && selected}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={action}
      style={({ pressed }) => [
        styles.button,
        width !== undefined && { width },
        selected && styles.selected,
        focused && styles.focused,
        pressed && styles.pressed,
      ]}
    >
      <Text numberOfLines={1} style={[styles.label, selected && styles.selectedLabel]}>
        {label}
      </Text>
    </Pressable>
  );
}

export function Navigation({
  sidebar,
  tab,
  admin,
  child,
  select,
  switchAccount,
  switchServer,
  signOut,
}: {
  sidebar: boolean;
  tab: NativeTab;
  admin: boolean;
  child: boolean;
  select: (tab: NativeTab) => void;
  switchAccount: () => void;
  switchServer: () => void;
  signOut: () => void;
}) {
  const styles = useNavigationStyles();
  const { width, fontScale } = useWindowDimensions();
  const [available, setAvailable] = useState(width - 48);
  const visible = destinations.filter(
    ([value]) => (value !== "downloads" || admin) && (value !== "requests" || !child),
  );
  const columns = sidebar
    ? 1
    : available >= 720 && Platform.isTV
      ? visible.length
      : Math.min(4, Math.max(1, Math.floor((available + 6) / (84 * fontScale + 6))));
  const buttonWidth = (available - (columns - 1) * 6) / columns;
  return (
    <View style={[styles.navigation, sidebar && { width: 220 }]}>
      <View style={styles.header}>
        <Image
          source={require("./assets/foxytail.png")}
          accessibilityLabel="Foxytail"
          accessible={!Platform.isTV}
          resizeMode="contain"
          style={styles.brand}
        />
        <View style={styles.actions}>
          <NavigationButton label="Switch account" action={switchAccount} />
          <NavigationButton label="Switch server" action={switchServer} />
          <NavigationButton label="Sign out" action={signOut} />
        </View>
      </View>
      <TVFocusGuideView
        accessibilityRole="tablist"
        autoFocus={Platform.isTV}
        trapFocusLeft={Platform.isTV && !sidebar}
        trapFocusRight={Platform.isTV && !sidebar}
        style={styles.tabs}
        onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
      >
        {visible.map(([value, label]) => (
          <NavigationButton
            key={value}
            label={label}
            selected={tab === value}
            width={buttonWidth}
            action={() => select(value)}
          />
        ))}
      </TVFocusGuideView>
    </View>
  );
}

function useNavigationStyles() {
  const { theme } = useTheme();
  return useMemo(
    () =>
      StyleSheet.create({
        navigation: { gap: 12, marginBottom: 12 },
        header: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
        },
        brand: {
          width: 128,
          height: 32,
          tintColor: theme.mode === "light" ? theme.colors.text : undefined,
        },
        actions: { flexDirection: "row", gap: 6 },
        tabs: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
        button: {
          minHeight: Platform.isTV ? 48 : 44,
          justifyContent: "center",
          alignItems: "center",
          borderRadius: themeMetrics(theme).radius,
          borderWidth: 2,
          borderColor: "transparent",
          backgroundColor: theme.colors.surface,
          paddingHorizontal: Platform.isTV ? 8 : 4,
          paddingVertical: 8,
        },
        label: { color: theme.colors.text, fontSize: Platform.isTV ? 17 : 13, fontWeight: "600" },
        selected: { backgroundColor: theme.colors.raised },
        selectedLabel: { color: theme.colors.accent },
        focused: { borderColor: theme.colors.accent, backgroundColor: theme.colors.raised },
        pressed: { opacity: 0.7 },
      }),
    [theme],
  );
}
