import { useState } from "react";
import {
  ActivityIndicator,
  FlatList,
  Image,
  Pressable,
  StyleSheet,
  TVFocusGuideView,
  View,
} from "react-native";
import { themeMetrics } from "@foxytail/design";
import { Button } from "../controls";
import { Text } from "../ThemedText";
import { ThemedModal } from "../ThemedModal";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { useDeviceEvent } from "../useDeviceEvent";
import { AppGlyph } from "./AppGlyph";
import { launchApp, useLauncher, type LauncherApp } from "./launcherStore";

const columns = 5;
const gap = 16;
const focusRoom = 6;

function AppTile({
  app,
  width,
  position,
  editing,
  preferredFocus,
  action,
}: {
  app: LauncherApp;
  width: number;
  position: number;
  editing: boolean;
  preferredFocus: boolean;
  action: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const [failedBanner, setFailedBanner] = useState<string | null>(null);
  const banner = app.banner && failedBanner !== app.banner ? app.banner : null;
  const pinned = position >= 0;
  return (
    <Pressable
      accessibilityRole={editing ? "checkbox" : "button"}
      accessibilityLabel={app.label}
      accessibilityState={editing ? { checked: pinned } : undefined}
      hasTVPreferredFocus={preferredFocus}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={action}
      style={({ pressed }) => [
        { width, gap: 8 },
        editing && !pinned && !focused && styles.dimmed,
        pressed && styles.pressed,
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
          focused && {
            borderColor: palette.accent,
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: 2,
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
        {editing && pinned && (
          <View style={[styles.badge, { backgroundColor: palette.accent }]}>
            <Text style={[styles.badgeText, { color: palette.onAccent }]}>{position + 1}</Text>
          </View>
        )}
      </View>
      <Text
        numberOfLines={1}
        style={[textStyles.label, { color: focused ? palette.text : palette.muted }]}
      >
        {app.label}
      </Text>
    </Pressable>
  );
}

export function AppsDialog({ close }: { close: () => void }) {
  const palette = usePalette();
  const { loaded, apps, pinnedPosition, togglePinned } = useLauncher();
  const [editing, setEditing] = useState(false);
  const [width, setWidth] = useState(0);
  useDeviceEvent("foxytailHome", close);
  const tileWidth = Math.floor((width - focusRoom * 2 - gap * (columns - 1)) / columns);
  return (
    <ThemedModal
      title="Apps"
      size="wide"
      close={close}
      heading={
        <View style={styles.heading}>
          <Text accessibilityRole="header" style={textStyles.section}>
            {editing ? "Sidebar apps" : "Apps"}
          </Text>
          {apps.length > 0 && (
            <Button
              title={editing ? "Done" : "Edit sidebar"}
              icon={editing ? "check" : "edit"}
              primary={editing}
              action={() => setEditing((value) => !value)}
            />
          )}
        </View>
      }
    >
      <TVFocusGuideView
        autoFocus
        style={styles.list}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      >
        {!loaded ? (
          <ActivityIndicator style={styles.status} color={palette.accent} />
        ) : apps.length === 0 ? (
          <Text style={[styles.status, { color: palette.muted }]}>No apps found.</Text>
        ) : (
          tileWidth > 0 && (
            <FlatList
              data={apps}
              numColumns={columns}
              keyExtractor={(app) => app.package}
              columnWrapperStyle={{ gap }}
              contentContainerStyle={{ gap: gap + 4, padding: focusRoom }}
              renderItem={({ item, index }) => (
                <AppTile
                  app={item}
                  width={tileWidth}
                  position={pinnedPosition(item.package)}
                  editing={editing}
                  preferredFocus={index === 0}
                  action={() => {
                    if (editing) togglePinned(item.package);
                    else {
                      close();
                      launchApp(item.package);
                    }
                  }}
                />
              )}
            />
          )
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
  list: { flexShrink: 1, minHeight: 0 },
  status: { paddingVertical: 48, textAlign: "center" },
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
});
