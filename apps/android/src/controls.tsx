import { Text } from "./ThemedText";
import { useEffect, useState, type ReactNode } from "react";
import { useTheme } from "./ThemeProvider";
import { themeMetrics, type Theme } from "@foxytail/design";
import {
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
  Platform,
  ActivityIndicator,
  type TextInputProps,
} from "react-native";
import { themePalette, usePalette } from "./palette";
import { fontFamily, textStyles, themeText } from "./typography";
import { Icon, type IconName } from "./Icon";

export function Input({ style, onFocus, onBlur, ...props }: TextInputProps) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...props}
      style={[styles.input, style, focused && styles.inputFocused]}
      placeholderTextColor={palette.muted}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
    />
  );
}

const focusScrollMargin = 72;
export const listEndPadding = Platform.isTV ? focusScrollMargin : 32;
export const focusInset = Platform.isTV ? 16 : 0;
export const pageScroll = {
  style: { marginHorizontal: -focusInset },
  contentContainerStyle: {
    paddingHorizontal: focusInset,
    paddingTop: focusInset / 2,
    paddingBottom: listEndPadding,
  },
};

const minimumTouchTarget = 48;

function touchSlop(height: number) {
  if (Platform.isTV || height >= minimumTouchTarget) return undefined;
  return (minimumTouchTarget - height) / 2;
}

export function SearchField({ style, ...props }: TextInputProps) {
  const palette = usePalette();
  return (
    <View style={[{ justifyContent: "center" }, style]}>
      <Input {...props} style={{ borderRadius: 999, paddingLeft: 42, marginVertical: 0 }} />
      <View pointerEvents="none" style={{ position: "absolute", left: 15 }}>
        <Icon name="search" size={18} color={palette.muted} />
      </View>
    </View>
  );
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      <Input accessibilityLabel={label} {...props} style={[{ marginVertical: 0 }, props.style]} />
    </View>
  );
}

export function Check({
  label,
  value,
  change,
  disabled = false,
  preferredFocus = false,
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
  disabled?: boolean;
  preferredFocus?: boolean;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled: Platform.isTV ? undefined : disabled }}
      disabled={!Platform.isTV && disabled}
      hasTVPreferredFocus={Platform.isTV && preferredFocus}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled) change(!value);
      }}
      style={({ pressed }) => [
        styles.check,
        focused && styles.focused,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <View
        importantForAccessibility="no-hide-descendants"
        style={[styles.switchTrack, value && { backgroundColor: palette.accent }]}
      >
        <View style={[styles.switchThumb, value && { alignSelf: "flex-end" }]} />
      </View>
      <Text style={styles.text}>{label}</Text>
    </Pressable>
  );
}

export function Button({
  title,
  action,
  disabled = false,
  selected = false,
  busy = false,
  label,
  primary = false,
  icon,
  preferredFocus = false,
  destructive = false,
  onFocused,
}: {
  title?: string;
  action: () => void;
  disabled?: boolean;
  selected?: boolean;
  busy?: boolean;
  label?: string;
  primary?: boolean;
  icon?: IconName;
  preferredFocus?: boolean;
  destructive?: boolean;
  onFocused?: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const [claimed, setClaimed] = useState(false);
  const [settled, setSettled] = useState(false);
  const available = Platform.isTV && preferredFocus && !disabled && !busy;
  useEffect(() => {
    setSettled(false);
    if (!available) return;
    const frame = requestAnimationFrame(() => setSettled(true));
    return () => cancelAnimationFrame(frame);
  }, [available]);
  const claimFocus = available && settled && !claimed;
  const revealed = !title && Boolean(label) && focused && Platform.isTV;
  const text = title ?? (revealed ? label : undefined);
  const foreground = primary
    ? palette.onAccent
    : destructive
      ? palette.danger
      : selected
        ? palette.accent
        : palette.text;
  return (
    <Pressable
      hasTVPreferredFocus={claimFocus}
      hitSlop={touchSlop(styles.button.minHeight)}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{
        disabled: Platform.isTV ? undefined : disabled || busy,
        selected,
        busy,
      }}
      disabled={!Platform.isTV && (disabled || busy)}
      onFocus={() => {
        setFocused(true);
        setClaimed(true);
        onFocused?.();
      }}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled && !busy) action();
      }}
      style={({ pressed }) => [
        styles.button,
        !title && !revealed && styles.iconOnly,
        revealed && styles.iconRevealed,
        selected && styles.selected,
        destructive && styles.destructive,
        focused && styles.focused,
        primary && styles.primary,
        focused && primary && styles.primaryFocused,
        pressed && styles.pressed,
        (disabled || busy) && styles.disabled,
      ]}
    >
      {busy ? (
        <ActivityIndicator size="small" color={foreground} />
      ) : (
        icon && <Icon name={icon} size={18} color={foreground} />
      )}
      {text && (
        <Text
          numberOfLines={1}
          style={[
            styles.label,
            { color: primary || destructive ? foreground : palette.text },
            primary && { fontWeight: "700" },
          ]}
        >
          {text}
        </Text>
      )}
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  action,
  disabled = false,
  active = false,
  count = 0,
}: {
  icon: IconName;
  label: string;
  action: () => void;
  disabled?: boolean;
  active?: boolean;
  count?: number;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Platform.isTV ? undefined : disabled }}
      hitSlop={touchSlop(styles.iconButton.height)}
      disabled={!Platform.isTV && disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled) action();
      }}
      style={({ pressed }) => [
        styles.iconButton,
        active && { backgroundColor: palette.accentSoft },
        focused && styles.iconFocused,
        focused && Platform.isTV && styles.iconLabelled,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Icon
        name={icon}
        size={20}
        color={active ? palette.accent : focused ? palette.text : palette.muted}
      />
      {focused && Platform.isTV && (
        <Text numberOfLines={1} style={[styles.label, { color: palette.text }]}>
          {label}
        </Text>
      )}
      {count > 0 && (
        <Text accessibilityElementsHidden importantForAccessibility="no" style={styles.iconCount}>
          {count}
        </Text>
      )}
    </Pressable>
  );
}

export function Chip({
  title,
  action,
  selected = false,
  disabled = false,
  icon,
  label,
}: {
  title: string;
  action: () => void;
  selected?: boolean;
  disabled?: boolean;
  icon?: IconName;
  label?: string;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const foreground = selected ? palette.accent : focused ? palette.text : palette.muted;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ selected, disabled: Platform.isTV ? undefined : disabled }}
      hitSlop={touchSlop(styles.chip.minHeight)}
      disabled={!Platform.isTV && disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled) action();
      }}
      style={({ pressed }) => [
        styles.chip,
        selected && styles.selected,
        focused && styles.focused,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      {icon && <Icon name={icon} size={15} color={foreground} />}
      <Text style={[styles.chipText, { color: selected ? palette.text : foreground }]}>
        {title}
      </Text>
    </Pressable>
  );
}

const rowRingInset = Platform.isTV ? 6 : 0;

export function Loading({ label = "Loading" }: { label?: string }) {
  const palette = usePalette();
  return (
    <View style={{ padding: 32, alignItems: "center" }}>
      <ActivityIndicator color={palette.accent} size="large" accessibilityLabel={label} />
    </View>
  );
}

export function ChipRow({ children }: { children: ReactNode }) {
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, marginHorizontal: -rowRingInset }}
      contentContainerStyle={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 4,
        paddingHorizontal: rowRingInset,
      }}
    >
      {children}
    </ScrollView>
  );
}

export function ActionRow({ children }: { children: ReactNode }) {
  const styles = useStyles();
  if (!Platform.isTV) return <View style={styles.row}>{children}</View>;
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, marginHorizontal: -rowRingInset }}
      contentContainerStyle={{
        flexDirection: "row",
        alignItems: "center",
        paddingVertical: 4,
        paddingHorizontal: rowRingInset,
      }}
    >
      {children}
    </ScrollView>
  );
}

function createStyles(theme: Theme) {
  const palette = themePalette(theme);
  const metrics = themeMetrics(theme);
  const controlHeight = Platform.isTV ? 32 : metrics.controlHeight;
  const ring = {
    outlineColor: palette.accent,
    outlineStyle: "solid",
    outlineWidth: 2,
    outlineOffset: 2,
  } as const;
  return StyleSheet.create({
    text: { color: palette.text, fontFamily, ...textStyles.body },
    label: { color: palette.text, fontFamily, ...textStyles.label },
    muted: { color: palette.muted, fontFamily, ...textStyles.small },
    error: { color: palette.danger, fontFamily, ...textStyles.body },
    heading: { color: palette.text, fontFamily, ...textStyles.title, marginVertical: 12 },
    section: { color: palette.text, fontFamily, ...textStyles.section },
    input: {
      borderWidth: 1,
      borderColor: palette.hairlineStrong,
      color: palette.text,
      backgroundColor: palette.field,
      fontFamily,
      ...textStyles.body,
      ...themeText(theme, textStyles.body),
      paddingHorizontal: Platform.isTV ? 12 : 14,
      paddingVertical: Platform.isTV ? 5 : 8,
      borderRadius: metrics.radius,
      minWidth: 0,
      minHeight: controlHeight,
      marginVertical: 6,
    },
    inputFocused: { borderColor: palette.accent },
    button: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      minHeight: controlHeight,
      paddingHorizontal: Platform.isTV ? 12 : 16,
      paddingVertical: Platform.isTV ? 5 : 8,
      borderRadius: metrics.radius,
      backgroundColor: palette.control,
      borderWidth: 1,
      borderColor: palette.hairlineStrong,
      margin: 4,
    },
    primary: {
      backgroundColor: palette.accent,
      borderColor: palette.accent,
    },
    iconOnly: { width: controlHeight, paddingHorizontal: 0, borderRadius: controlHeight / 2 },
    iconRevealed: { borderRadius: controlHeight / 2 },
    primaryFocused: { borderColor: palette.text },
    destructive: { borderColor: `${palette.danger}66` },
    selected: { backgroundColor: palette.accentSoft, borderColor: palette.accentBorder },
    focused: { ...ring, backgroundColor: palette.surfaceHover },
    iconButton: {
      width: controlHeight,
      height: controlHeight,
      borderRadius: controlHeight / 2,
      alignItems: "center",
      justifyContent: "center",
    },
    iconFocused: { ...ring, backgroundColor: palette.hairlineStrong },
    iconLabelled: { width: "auto", flexDirection: "row", gap: 8, paddingHorizontal: 10 },
    iconCount: {
      position: "absolute",
      top: 0,
      right: 0,
      minWidth: 16,
      height: 16,
      paddingHorizontal: 4,
      borderRadius: 8,
      overflow: "hidden",
      backgroundColor: palette.accent,
      color: palette.onAccent,
      fontSize: 10,
      fontWeight: "700",
      lineHeight: 16,
      textAlign: "center",
    },
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      minHeight: Platform.isTV ? 26 : 34,
      paddingHorizontal: Platform.isTV ? 10 : 12,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: palette.hairlineStrong,
    },
    chipText: { fontFamily, ...textStyles.small, fontWeight: "600" },
    check: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 10,
      minHeight: Platform.isTV ? controlHeight : minimumTouchTarget,
      paddingLeft: 4,
      paddingRight: 12,
      borderRadius: metrics.radius,
    },
    switchTrack: {
      width: Platform.isTV ? 36 : 40,
      height: Platform.isTV ? 20 : 22,
      padding: 2,
      borderRadius: 999,
      justifyContent: "center",
      backgroundColor: `${palette.text}33`,
    },
    switchThumb: {
      width: Platform.isTV ? 16 : 18,
      height: Platform.isTV ? 16 : 18,
      borderRadius: 999,
      backgroundColor: "#ffffff",
    },
    pressed: { transform: [{ scale: 0.97 }] },
    disabled: { opacity: 0.45 },
    row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
    item: {
      padding: metrics.padding,
      marginVertical: 6,
      backgroundColor: palette.surface,
      borderRadius: metrics.panelRadius,
      borderWidth: 1,
      borderColor: palette.hairline,
    },
    form: { gap: 12 },
  });
}

const sheets = new WeakMap<Theme, ReturnType<typeof createStyles>>();

export function useStyles() {
  const { theme } = useTheme();
  let sheet = sheets.get(theme);
  if (!sheet) {
    sheet = createStyles(theme);
    sheets.set(theme, sheet);
  }
  return sheet;
}
