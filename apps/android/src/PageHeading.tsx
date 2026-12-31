import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import {
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  type LayoutChangeEvent,
  type LayoutRectangle,
  type ScrollViewInstance,
} from "react-native";
import { useStyles } from "./controls";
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
  const { minHeight } = useStyles().actions;
  return (
    <View style={[styles.heading, (tabs !== undefined || children !== undefined) && { minHeight }]}>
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
  onLayout,
  palette,
}: {
  title: string;
  selected: boolean;
  disabled: boolean;
  preferredFocus: boolean;
  action: () => void;
  onLayout: (event: LayoutChangeEvent) => void;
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
      onLayout={onLayout}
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
  const scroll = useRef<ScrollViewInstance>(null);
  const visibleWidth = useRef(0);
  const layouts = useRef(new Map<Value, LayoutRectangle>());
  const revealSelected = useCallback(
    (animated: boolean) => {
      const selected = value && layouts.current.get(value);
      if (!selected || !visibleWidth.current) return;
      const margin = (visibleWidth.current - selected.width) / 2;
      scroll.current?.scrollTo({ x: Math.max(0, selected.x - margin), animated });
    },
    [value],
  );
  useEffect(() => revealSelected(true), [revealSelected]);
  return (
    <ScrollView
      ref={scroll}
      horizontal
      onLayout={({ nativeEvent }) => {
        visibleWidth.current = nativeEvent.layout.width;
        revealSelected(false);
      }}
      showsHorizontalScrollIndicator={false}
      style={styles.tabScroll}
      contentContainerStyle={[
        styles.tabs,
        { borderColor: palette.hairline, backgroundColor: palette.glass },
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
          onLayout={({ nativeEvent }) => {
            layouts.current.set(id, nativeEvent.layout);
            if (id === value) revealSelected(false);
          }}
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
