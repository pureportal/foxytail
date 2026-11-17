import { useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View } from "react-native";
import { Text } from "./ThemedText";
import { usePalette, type Palette } from "./palette";
import { fontFamily, textStyles } from "./typography";

const tabHeight = Platform.isTV ? 28 : 36;

export function PageHeading({
  title,
  tabs,
  children,
}: {
  title: string;
  tabs?: ReactNode;
  children?: ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={styles.heading}>
      <Text accessibilityRole="header" style={[styles.title, { color: palette.text }]}>
        {title}
      </Text>
      {tabs}
      {children && <View style={styles.actions}>{children}</View>}
    </View>
  );
}

function Tab({
  title,
  selected,
  disabled,
  preferredFocus,
  action,
  palette,
}: {
  title: string;
  selected: boolean;
  disabled: boolean;
  preferredFocus: boolean;
  action: () => void;
  palette: Palette;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ selected, disabled: Platform.isTV ? undefined : disabled }}
      disabled={!Platform.isTV && disabled}
      hasTVPreferredFocus={Platform.isTV && preferredFocus}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled) action();
      }}
      style={[
        styles.tab,
        selected && {
          backgroundColor: palette.raised,
          borderColor: palette.hairlineStrong,
        },
        focused && { backgroundColor: palette.surfaceHover, borderColor: palette.accent },
        disabled && { opacity: 0.45 },
      ]}
    >
      <Text style={[styles.tabText, { color: selected || focused ? palette.text : palette.muted }]}>
        {title}
      </Text>
    </Pressable>
  );
}

export function Tabs<Value extends string>({
  options,
  value,
  change,
  disabled = false,
  preferredFocus = false,
}: {
  options: readonly (readonly [Value, string])[];
  value: Value | null;
  change: (value: Value) => void;
  disabled?: boolean;
  preferredFocus?: boolean;
}) {
  const palette = usePalette();
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={styles.tabScroll}
      contentContainerStyle={[
        styles.tabs,
        { borderColor: palette.hairline, backgroundColor: palette.panel },
      ]}
    >
      {options.map(([id, title]) => (
        <Tab
          key={id}
          title={title}
          selected={id === value}
          disabled={disabled}
          preferredFocus={preferredFocus && id === value}
          action={() => change(id)}
          palette={palette}
        />
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 4,
    marginBottom: 12,
  },
  title: { flexShrink: 0, fontFamily, ...textStyles.title },
  actions: {
    flexDirection: "row",
    flexShrink: 0,
    alignItems: "center",
    gap: 4,
    marginLeft: "auto",
  },
  tabScroll: { flexGrow: 0, flexShrink: 1 },
  tabs: {
    flexDirection: "row",
    gap: 2,
    padding: 3,
    borderWidth: 1,
    borderRadius: 999,
  },
  tab: {
    justifyContent: "center",
    minHeight: tabHeight,
    paddingHorizontal: Platform.isTV ? 12 : 14,
    borderWidth: 1,
    borderColor: "transparent",
    borderRadius: 999,
  },
  tabText: { fontFamily, ...textStyles.small, fontWeight: "600" },
});
