import { themeMetrics, type Theme } from "@foxytail/design";
import { clockLabel } from "@foxytail/features";
import { Text } from "./ThemedText";
import { useState, type ComponentRef, type ReactNode, type Ref } from "react";
import { useTheme } from "./ThemeProvider";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TVFocusGuideView,
  View,
  useWindowDimensions,
} from "react-native";
import { Icon, type IconName } from "./Icon";
import { themePalette, usePalette } from "./palette";
import { textStyles } from "./typography";
import { ThemedModal } from "./ThemedModal";
import { useMinuteClock } from "./useMinuteClock";
import { distribution } from "./distribution";
import { AppsDialog } from "./launcher/AppsDialog";
import { openSystemSettings, useLauncher } from "./launcher/launcherStore";

type DestinationGroup = "home" | "media" | "explore" | "saved" | "settings";

type DestinationElement = ComponentRef<typeof View>;

export type AccountAction = { label: string; icon: IconName; action: () => void };

const destinations = [
  ["home", "Home", "home", "home"],
  ["movies", "Movies", "movies", "media"],
  ["series", "Series", "series", "media"],
  ["music", "Music", "music", "media"],
  ["books", "Books", "book", "media"],
  ["youtube", "YouTube", "youtube", "media"],
  ["ask", "Ask AI", "sparkles", "explore"],
  ["discover", "Discover", "discover", "explore"],
  ["requests", "Requests", "requests", "explore"],
  ["upcoming", "Coming up", "calendar", "explore"],
  ["downloads", "Downloads", "download", "explore"],
  ["collections", "Collections", "collections", "saved"],
  ["offline", "Offline", "offline", "saved"],
  ["settings", "Settings", "settings", "settings"],
] as const satisfies ReadonlyArray<readonly [string, string, IconName, DestinationGroup]>;

const grownUpTabs: readonly NativeTab[] = ["discover", "requests", "upcoming", "youtube"];

const groupHeadings = [
  ["media", "Media"],
  ["explore", "Explore"],
  ["saved", "Saved"],
] as const satisfies ReadonlyArray<readonly [DestinationGroup, string]>;

export type NativeTab = (typeof destinations)[number][0];

export type NavigationLayout = "sidebar" | "tabs" | "bar";

const barTabs: readonly NativeTab[] = ["home", "movies", "series", "discover"];

export function useNavigationLayout(): NavigationLayout {
  const { width } = useWindowDimensions();
  const { theme } = useTheme();
  if (theme.layout.navigation === "sidebar" && (Platform.isTV || width >= 1000)) return "sidebar";
  return Platform.isTV || width >= 600 ? "tabs" : "bar";
}

export function tabLabel(tab: NativeTab) {
  return destinations.find(([value]) => value === tab)![1];
}

function Destination({
  label,
  icon,
  selected = false,
  preferredFocus = false,
  action,
  width,
  role = "tab",
  ref,
}: {
  label: string;
  icon: IconName;
  selected?: boolean;
  preferredFocus?: boolean;
  action: () => void;
  width?: number;
  role?: "tab" | "button";
  ref?: Ref<DestinationElement>;
}) {
  const styles = useNavigationStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      ref={ref}
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      hasTVPreferredFocus={Platform.isTV && preferredFocus}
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
  const { width } = useWindowDimensions();
  const compact = !Platform.isTV && width < 480;
  return (
    <View style={styles.header}>
      <Image
        source={compact ? require("./assets/foxytail-mark.png") : require("./assets/foxytail.png")}
        accessibilityLabel="Foxytail"
        accessible={!Platform.isTV}
        resizeMode="contain"
        style={compact ? styles.mark : styles.brand}
      />
      <View style={[styles.actions, compact && styles.compactActions]}>
        {children}
        {Platform.isTV && <Clock />}
      </View>
    </View>
  );
}

function Clock() {
  const styles = useNavigationStyles();
  const now = useMinuteClock();
  return <Text style={styles.clock}>{clockLabel(now)}</Text>;
}

function BarItem({
  label,
  icon,
  selected,
  action,
  role,
}: {
  label: string;
  icon: IconName;
  selected: boolean;
  action: () => void;
  role: "tab" | "button";
}) {
  const styles = useNavigationStyles();
  const palette = usePalette();
  return (
    <Pressable
      accessibilityRole={role}
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      onPress={action}
      style={({ pressed }) => [
        styles.barItem,
        selected && styles.barSelected,
        pressed && styles.pressed,
      ]}
    >
      <Icon name={icon} size={20} color={selected ? palette.accent : palette.muted} />
      <Text numberOfLines={1} style={[styles.barLabel, selected && { color: palette.text }]}>
        {label}
      </Text>
    </Pressable>
  );
}

function DestinationGroups({
  entries,
  tab,
  focusSelected = false,
  select,
  selectedRef,
  apps,
  actions,
}: {
  entries: (typeof destinations)[number][];
  tab: NativeTab;
  focusSelected?: boolean;
  select: (tab: NativeTab) => void;
  selectedRef?: Ref<DestinationElement>;
  apps?: ReactNode;
  actions?: ReactNode;
}) {
  const styles = useNavigationStyles();
  const group = (name: DestinationGroup) =>
    entries
      .filter((destination) => destination[3] === name)
      .map(([value, label, icon]) => (
        <Destination
          key={value}
          ref={tab === value ? selectedRef : undefined}
          label={label}
          icon={icon}
          selected={tab === value}
          preferredFocus={focusSelected && tab === value}
          action={() => select(value)}
        />
      ));
  return (
    <>
      {group("home")}
      {apps}
      {groupHeadings.map(([name, heading]) => {
        const items = group(name);
        if (!items.length) return null;
        return (
          <View key={name} style={styles.group}>
            <Text accessibilityRole="header" style={styles.heading}>
              {heading}
            </Text>
            {items}
          </View>
        );
      })}
      <View style={styles.spacer} />
      {group("settings")}
      {actions}
    </>
  );
}

function TabBar({
  entries,
  tab,
  select,
  account,
}: {
  entries: (typeof destinations)[number][];
  tab: NativeTab;
  select: (tab: NativeTab) => void;
  account: readonly AccountAction[];
}) {
  const styles = useNavigationStyles();
  const [more, setMore] = useState(false);
  const primary = entries.filter(([value]) => barTabs.includes(value));
  const secondary = entries.filter(([value]) => !barTabs.includes(value));
  return (
    <View accessibilityRole="tablist" style={styles.bar}>
      {primary.map(([value, label, icon]) => (
        <BarItem
          key={value}
          label={label}
          icon={icon}
          role="tab"
          selected={tab === value}
          action={() => select(value)}
        />
      ))}
      <BarItem
        label="More"
        icon="more"
        role="button"
        selected={secondary.some(([value]) => value === tab)}
        action={() => setMore(true)}
      />
      {more && (
        <ThemedModal title="More" close={() => setMore(false)}>
          <ScrollView contentContainerStyle={styles.sheet}>
            <DestinationGroups
              entries={secondary}
              tab={tab}
              select={(value) => {
                setMore(false);
                select(value);
              }}
              actions={account.map(({ label, icon, action }) => (
                <Destination
                  key={label}
                  role="button"
                  label={label}
                  icon={icon}
                  action={() => {
                    setMore(false);
                    action();
                  }}
                />
              ))}
            />
          </ScrollView>
        </ThemedModal>
      )}
    </View>
  );
}

export function Navigation({
  layout,
  tab,
  focusSelected,
  admin,
  child,
  settings,
  assistant,
  select,
  account,
}: {
  layout: NavigationLayout;
  tab: NativeTab;
  focusSelected: boolean;
  admin: boolean;
  child: boolean;
  settings: boolean;
  assistant: boolean;
  select: (tab: NativeTab) => void;
  account: readonly AccountAction[];
}) {
  const styles = useNavigationStyles();
  const { home } = useLauncher();
  const [browsingApps, setBrowsingApps] = useState(false);
  const { width, fontScale } = useWindowDimensions();
  const [available, setAvailable] = useState(width - 48);
  const [selectedDestination, setSelectedDestination] = useState<DestinationElement | null>(null);
  const entry = Platform.isTV && selectedDestination ? [selectedDestination] : undefined;
  const visible = destinations.filter(
    ([value]) =>
      (value !== "downloads" || admin) &&
      (value !== "ask" || assistant) &&
      (value !== "settings" || settings) &&
      (value !== "youtube" || distribution.youtube !== null) &&
      (!grownUpTabs.includes(value) || !child),
  );
  if (layout === "bar")
    return <TabBar entries={visible} tab={tab} select={select} account={account} />;
  if (layout === "sidebar") {
    const launcher = Platform.isTV && !child;
    return (
      <TVFocusGuideView
        accessibilityRole="tablist"
        destinations={entry}
        trapFocusUp={Platform.isTV}
        trapFocusDown={Platform.isTV}
        trapFocusLeft={Platform.isTV}
        style={styles.sidebar}
      >
        <ScrollView
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.sidebarContent}
        >
          <DestinationGroups
            entries={visible}
            tab={tab}
            focusSelected={focusSelected}
            select={select}
            selectedRef={setSelectedDestination}
            apps={
              launcher && (
                <Destination
                  role="button"
                  label="Apps"
                  icon="more"
                  action={() => setBrowsingApps(true)}
                />
              )
            }
            actions={
              launcher &&
              home && (
                <Destination
                  role="button"
                  label="TV settings"
                  icon="system"
                  action={openSystemSettings}
                />
              )
            }
          />
        </ScrollView>
        {browsingApps && <AppsDialog close={() => setBrowsingApps(false)} />}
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
      destinations={entry}
      trapFocusLeft={Platform.isTV}
      trapFocusRight={Platform.isTV}
      style={styles.tabs}
      onLayout={(event) => setAvailable(event.nativeEvent.layout.width)}
    >
      {visible.map(([value, label, icon]) => (
        <Destination
          key={value}
          ref={tab === value ? setSelectedDestination : undefined}
          label={label}
          icon={icon}
          selected={tab === value}
          preferredFocus={focusSelected && tab === value}
          width={buttonWidth}
          action={() => select(value)}
        />
      ))}
    </TVFocusGuideView>
  );
}

function createNavigationStyles(theme: Theme) {
  const palette = themePalette(theme);
  const metrics = themeMetrics(theme);
  return StyleSheet.create({
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 12,
      minHeight: Platform.isTV ? 40 : 56,
      paddingBottom: 8,
      marginBottom: 8,
      borderBottomWidth: 1,
      borderBottomColor: palette.hairline,
    },
    mark: { width: 32, height: 32 },
    compactActions: { gap: 0 },
    bar: {
      flexDirection: "row",
      gap: 4,
      padding: 6,
      borderRadius: metrics.panelRadius * 1.35,
      borderWidth: 1,
      borderColor: palette.hairline,
      backgroundColor: palette.surface,
    },
    barItem: {
      flex: 1,
      minHeight: 52,
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      paddingHorizontal: 2,
      borderRadius: metrics.panelRadius,
      borderWidth: 1,
      borderColor: "transparent",
    },
    barSelected: { backgroundColor: palette.hairline, borderColor: palette.accentTint },
    barLabel: { fontSize: 11, lineHeight: 14, fontWeight: "600", color: palette.muted },
    sheet: { gap: 2, paddingBottom: 8 },
    brand: {
      width: Platform.isTV ? 96 : 128,
      height: Platform.isTV ? 24 : 32,
      tintColor: theme.mode === "light" ? theme.colors.text : undefined,
    },
    actions: { flexDirection: "row", alignItems: "center", gap: 4 },
    clock: {
      ...textStyles.label,
      color: palette.text,
      fontSize: 18,
      fontVariant: ["tabular-nums"],
      marginLeft: 12,
    },
    sidebar: {
      width: Platform.isTV ? 168 : 228,
      marginBottom: Platform.isTV ? 12 : 0,
      borderRadius: metrics.panelRadius * 1.35,
      borderWidth: 1,
      borderColor: palette.glassBorder,
      backgroundColor: palette.glass,
    },
    sidebarContent: { flexGrow: 1, padding: 8, gap: 2 },
    tabs: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 12 },
    group: { gap: 2, marginTop: Platform.isTV ? 8 : 16 },
    heading: {
      paddingHorizontal: 12,
      paddingBottom: 4,
      color: palette.muted,
      fontSize: Platform.isTV ? 11 : 12,
      fontWeight: "700",
      letterSpacing: 1,
      textTransform: "uppercase",
    },
    spacer: { flex: 1 },
    destination: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      minHeight: Platform.isTV ? 28 : 44,
      paddingHorizontal: 12,
      borderRadius: metrics.radius,
      borderWidth: 1,
      borderColor: "transparent",
    },
    selected: {
      backgroundColor: palette.hairline,
      borderColor: palette.accentTint,
    },
    focused: {
      backgroundColor: palette.hairlineStrong,
      outlineColor: palette.accent,
      outlineStyle: "solid",
      outlineWidth: 2,
      outlineOffset: -2,
    },
    pressed: { transform: [{ scale: 0.98 }] },
    indicator: {
      position: "absolute",
      left: 4,
      top: Platform.isTV ? 7 : 10,
      bottom: Platform.isTV ? 7 : 10,
      width: 3,
      borderRadius: 2,
      backgroundColor: palette.accent,
    },
    label: { ...textStyles.label, color: palette.muted, flexShrink: 1 },
    tabLabel: { flexGrow: 1, textAlign: "center" },
  });
}

const navigationSheets = new WeakMap<Theme, ReturnType<typeof createNavigationStyles>>();

function useNavigationStyles() {
  const { theme } = useTheme();
  let sheet = navigationSheets.get(theme);
  if (!sheet) {
    sheet = createNavigationStyles(theme);
    navigationSheets.set(theme, sheet);
  }
  return sheet;
}
