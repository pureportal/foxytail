import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  ScrollView,
  StyleSheet,
  TVFocusGuideView,
  View,
} from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Button, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { ThemedModal, usePanelContentWidth } from "../ThemedModal";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { useDeviceEvent } from "../useDeviceEvent";
import { AppTile, type FocusDirection } from "./AppTile";
import { launchApp, requestHomeRole, useLauncher, type LauncherApp } from "./launcherStore";

const columns = 5;
const gap = 16;
const focusRoom = 6;

function PinnedOrder({
  apps,
  width,
  moving,
  setMoving,
  move,
}: {
  apps: readonly LauncherApp[];
  width: number;
  moving: string | null;
  setMoving: (packageName: string | null) => void;
  move: (packageName: string, position: number) => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  return (
    <View style={styles.pinned}>
      <Text accessibilityRole="header" style={textStyles.label}>
        Order
      </Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={{ gap, padding: focusRoom }}
      >
        {!apps.length && (
          <View
            style={[
              styles.slot,
              {
                width,
                borderRadius: themeMetrics(theme).radius,
                borderColor: palette.hairlineStrong,
              },
            ]}
          />
        )}
        {apps.map((app, position) => (
          <AppTile
            key={position}
            app={app}
            width={width}
            label={moving === app.package ? `Move ${app.label}` : app.label}
            badge={position + 1}
            moving={moving === app.package}
            preferredFocus={position === 0}
            hold={
              moving
                ? ([
                    "up",
                    "down",
                    ...(position === 0 ? ["left"] : []),
                    ...(position === apps.length - 1 ? ["right"] : []),
                  ] as FocusDirection[])
                : []
            }
            action={() => setMoving(moving === app.package ? null : app.package)}
            focused={() => {
              if (moving && moving !== app.package) move(moving, position);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );
}

export function AppsDialog({ close }: { close: () => void }) {
  const palette = usePalette();
  const controls = useStyles();
  const { loaded, home, apps, pinnedApps, pinnedPosition, togglePinned, movePinned } =
    useLauncher();
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState<string | null>(null);
  const width = usePanelContentWidth("wide");
  useDeviceEvent("foxytailHome", close);
  const tileWidth = Math.floor((width - focusRoom * 2 - gap * (columns - 1)) / columns);
  return (
    <ThemedModal
      title="Apps"
      size="wide"
      steady
      close={moving ? () => setMoving(null) : close}
      heading={
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={textStyles.section}>
            {editing ? "Home apps" : "Apps"}
          </Text>
          <View style={[controls.actions, styles.actions]}>
            {loaded && !home && !editing && (
              <Button title="Set as home app" icon="home" action={requestHomeRole} />
            )}
            {apps.length > 0 && !moving && (
              <Button
                title={editing ? "Done" : "Edit Home apps"}
                icon={editing ? "check" : "edit"}
                primary={editing}
                action={() => setEditing((value) => !value)}
              />
            )}
          </View>
        </View>
      }
    >
      <TVFocusGuideView autoFocus style={styles.list}>
        {!loaded ? (
          <ActivityIndicator style={styles.status} color={palette.accent} />
        ) : apps.length === 0 ? (
          <Text style={[styles.status, { color: palette.muted }]}>No apps found.</Text>
        ) : (
          <FlatList
            data={apps}
            numColumns={columns}
            keyExtractor={(app) => app.package}
            removeClippedSubviews={false}
            columnWrapperStyle={{ gap }}
            contentContainerStyle={{ gap: gap + 4, padding: focusRoom }}
            ListHeaderComponent={
              editing ? (
                <PinnedOrder
                  apps={pinnedApps}
                  width={tileWidth}
                  moving={moving}
                  setMoving={setMoving}
                  move={movePinned}
                />
              ) : undefined
            }
            renderItem={({ item, index }) => {
              const position = pinnedPosition(item.package);
              return (
                <AppTile
                  app={item}
                  width={tileWidth}
                  checked={editing ? position >= 0 : undefined}
                  badge={editing && position >= 0 ? position + 1 : undefined}
                  dimmed={editing && position < 0}
                  focusable={moving === null}
                  preferredFocus={!editing && index === 0}
                  action={() => {
                    if (editing) togglePinned(item.package);
                    else {
                      close();
                      launchApp(item.package);
                    }
                  }}
                />
              );
            }}
          />
        )}
      </TVFocusGuideView>
    </ThemedModal>
  );
}

const styles = StyleSheet.create({
  heading: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  actions: { gap: 8 },
  list: { flex: 1, minHeight: 0 },
  status: { paddingVertical: 48, textAlign: "center" },
  pinned: { gap: 4, marginHorizontal: -focusRoom, marginBottom: 8 },
  slot: {
    aspectRatio: 16 / 9,
    marginBottom: 8 + textStyles.label.lineHeight,
    borderWidth: 1,
    borderStyle: "dashed",
  },
});
