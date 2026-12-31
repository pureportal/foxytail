import { useState } from "react";
import {
  Modal,
  Platform,
  Pressable,
  ScrollView,
  View,
  type AccessibilityActionEvent,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { themeMetrics } from "@foxytail/design";
import { Icon, type IconName } from "./Icon";
import Media from "./specs/NativeMedia";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

export type MenuEntry = {
  title: string;
  icon?: IconName;
  action: () => void;
  disabled?: boolean;
  destructive?: boolean;
};

const rowHeight = Platform.isTV ? 44 : 52;

function MenuRow({
  entry,
  separated,
  preferredFocus,
  choose,
}: {
  entry: MenuEntry;
  separated: boolean;
  preferredFocus: boolean;
  choose: (entry: MenuEntry) => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const color = entry.destructive ? palette.danger : palette.text;
  return (
    <>
      {separated && (
        <View
          style={{
            height: 1,
            marginVertical: 4,
            backgroundColor: palette.hairline,
          }}
        />
      )}
      <Pressable
        accessibilityRole="menuitem"
        accessibilityLabel={entry.title}
        accessibilityState={{ disabled: entry.disabled }}
        disabled={entry.disabled}
        hasTVPreferredFocus={Platform.isTV && preferredFocus}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={() => choose(entry)}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 16,
          minHeight: rowHeight,
          paddingHorizontal: 14,
          borderRadius: themeMetrics(theme).radius,
          backgroundColor: focused || pressed ? palette.surfaceHover : "transparent",
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineOffset: -2,
          outlineWidth: focused ? 2 : 0,
          opacity: entry.disabled ? 0.45 : 1,
        })}
      >
        {entry.icon && (
          <Icon
            name={entry.icon}
            size={20}
            color={entry.destructive ? palette.danger : focused ? palette.accent : palette.muted}
          />
        )}
        <Text numberOfLines={1} style={[textStyles.label, { flex: 1, color }]}>
          {entry.title}
        </Text>
      </Pressable>
    </>
  );
}

export function ActionMenu({
  title,
  entries,
  close,
}: {
  title: string;
  entries: MenuEntry[];
  close: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const choose = (entry: MenuEntry) => {
    close();
    entry.action();
  };
  const firstEnabled = entries.find((entry) => !entry.disabled);
  const rows = (
    <ScrollView style={{ flexGrow: 0 }}>
      {entries.map((entry, index) => (
        <MenuRow
          key={entry.title}
          entry={entry}
          separated={index > 0 && Boolean(entry.destructive) && !entries[index - 1]!.destructive}
          preferredFocus={entry === firstEnabled}
          choose={choose}
        />
      ))}
    </ScrollView>
  );
  if (Platform.isTV)
    return (
      <ThemedModal title={title} close={close}>
        {rows}
      </ThemedModal>
    );
  return (
    <Modal transparent visible onRequestClose={close} animationType="slide">
      <Pressable
        accessibilityLabel="Close"
        onPress={close}
        style={{
          flex: 1,
          justifyContent: "flex-end",
          backgroundColor: palette.scrim,
        }}
      >
        <Pressable
          accessibilityViewIsModal
          style={{
            maxHeight: "80%",
            width: "100%",
            maxWidth: 560,
            alignSelf: "center",
            borderTopLeftRadius: metrics.panelRadius * 1.35,
            borderTopRightRadius: metrics.panelRadius * 1.35,
            borderWidth: 1,
            borderBottomWidth: 0,
            borderColor: palette.glassBorder,
            backgroundColor: palette.surface,
          }}
        >
          <SafeAreaView edges={["bottom"]} style={{ padding: 10, paddingTop: 16, gap: 8 }}>
            <Text
              accessibilityRole="header"
              numberOfLines={1}
              style={[textStyles.section, { paddingHorizontal: 14 }]}
            >
              {title}
            </Text>
            {rows}
          </SafeAreaView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

export function useActionMenu(title: string, entries: (() => MenuEntry[]) | undefined) {
  const [shown, setShown] = useState<MenuEntry[] | null>(null);
  const open = entries && (() => setShown(entries()));
  return {
    open,
    pressProps: {
      onLongPress:
        open &&
        (() => {
          if (!Platform.isTV) Media.longPressFeedback();
          open();
        }),
      accessibilityActions: open && [{ name: "longpress", label: "More actions" }],
      onAccessibilityAction: (event: AccessibilityActionEvent) => {
        if (event.nativeEvent.actionName === "longpress") open?.();
      },
    },
    menu: shown && <ActionMenu title={title} entries={shown} close={() => setShown(null)} />,
  };
}
