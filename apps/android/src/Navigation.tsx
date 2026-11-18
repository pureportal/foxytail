import { themeMetrics, type Theme } from "@foxytail/design";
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
import { AppGlyph } from "./launcher/AppGlyph";
import { AppsDialog } from "./launcher/AppsDialog";
import {
  launchApp,
  openSystemSettings,
  useLauncher,
  type LauncherApp,
} from "./launcher/launcherStore";

type DestinationGroup = "home" | "media" | "explore" | "saved" | "settings";

type DestinationElement = ComponentRef<typeof View>;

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
  ["downloads", "Downloads", "download", "explore"],
  ["collections", "Collections", "collections", "saved"],
  ["offline", "Offline", "offline", "saved"],
  ["settings", "Settings", "settings", "settings"],
] as const satisfies ReadonlyArray<readonly [string, string, IconName, DestinationGroup]>;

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
  action,
  width,
  role = "tab",
  ref,
}: {
  label: string;
  icon: IconName | LauncherApp;
  selected?: boolean;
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
          {typeof icon === "string" ? (
            <Icon name={icon} size={20} color={selected ? palette.accent : palette.muted} />
          ) : (
            <AppGlyph app={icon} size={20} />
          )}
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
      <View style={[styles.actions, compact && styles.compactActions]}>{children}</View>
    </View>
  );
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

function AppDestinations({ apps, width }: { apps: readonly LauncherApp[]; width?: number }) {
  return apps.map((app) => (
    <Destination
      key={app.package}
      role="button"
      label={app.label}
      icon={app}
      width={width}
      action={() => launchApp(app.package)}
    />
  ));
}

function DestinationGroups({
  entries,
  tab,
  select,
  selectedRef,
  apps,
  system,
}: {
  entries: (typeof destinations)[number][];
  tab: NativeTab;
  select: (tab: NativeTab) => void;
  selectedRef?: Ref<DestinationElement>;
  apps?: ReactNode;
  system?: ReactNode;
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
          action={() => select(value)}
        />
      ));
  return (
    <>
      {group("home")}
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
      {apps && (
        <View style={styles.group}>
          <Text accessibilityRole="header" style={styles.heading}>
            Apps
          </Text>
          {apps}
        </View>
      )}
      <View style={styles.spacer} />
      {group("settings")}
      {system}
    </>
  );
}

function TabBar({
  entries,
  tab,
  select,
}: {
  entries: (typeof destinations)[number][];
  tab: NativeTab;
  select: (tab: NativeTab) => void;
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
  admin,
  child,
  settings,
  assistant,
  select,
}: {
  layout: NavigationLayout;
  tab: NativeTab;
  admin: boolean;
  child: boolean;
  settings: boolean;
  assistant: boolean;
  select: (tab: NativeTab) => void;
}) {
  const styles = useNavigationStyles();
  const { home, pinnedApps } = useLauncher();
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
      ((value !== "requests" && value !== "discover" && value !== "youtube") || !child),
  );
  if (layout === "bar") return <TabBar entries={visible} tab={tab} select={select} />;
  if (layout === "sidebar") {
    const launcher = Platform.isTV && !child;
    return (
      <TVFocusGuideView
        accessibilityRole="tablist"
        destinations={entry}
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
            select={select}
            selectedRef={setSelectedDestination}
            apps={
              (pinnedApps.length > 0 || launcher) && (
                <>
                  <AppDestinations apps={pinnedApps} />
                  {launcher && (
                    <Destination
                      role="button"
                      label="All apps"
                      icon="more"
                      action={() => setBrowsingApps(true)}
                    />
                  )}
                </>
              )
            }
            system={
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
    ? visible.length + pinnedApps.length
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
          width={buttonWidth}
          action={() => select(value)}
        />
      ))}
      <AppDestinations apps={pinnedApps} width={buttonWidth} />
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
    sidebar: {
      width: Platform.isTV ? 168 : 228,
      overflow: "hidden",
      borderRadius: metrics.panelRadius * 1.35,
      borderWidth: 1,
      borderColor: palette.hairline,
      backgroundColor: palette.panel,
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
