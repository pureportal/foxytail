import { Text } from "./ThemedText";
import { useEffect, useState } from "react";
import { useTheme } from "./ThemeProvider";
import { themeMetrics, type Theme } from "@foxytail/design";
import {
  Pressable,
  StyleSheet,
  TextInput,
  View,
  Switch,
  Platform,
  ActivityIndicator,
  type TextInputProps,
} from "react-native";
import { themePalette, usePalette } from "./palette";
import { fontFamily, textStyles } from "./typography";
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
}: {
  label: string;
  value: boolean;
  change: (value: boolean) => void;
  disabled?: boolean;
}) {
  const styles = useStyles();
  const palette = usePalette();
  return (
    <View style={[styles.row, { gap: 8 }]}>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={change}
        disabled={disabled}
        trackColor={{ false: palette.border, true: palette.accent }}
        thumbColor={value ? palette.text : palette.muted}
      />
      <Text style={styles.text}>{label}</Text>
    </View>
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
}: {
  title: string;
  action: () => void;
  disabled?: boolean;
  selected?: boolean;
  busy?: boolean;
  label?: string;
  primary?: boolean;
  icon?: IconName;
  preferredFocus?: boolean;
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
  const foreground = primary ? palette.onAccent : selected ? palette.accent : palette.text;
  return (
    <Pressable
      hasTVPreferredFocus={claimFocus}
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: disabled || busy, selected, busy }}
      disabled={disabled || busy}
      onFocus={() => {
        setFocused(true);
        setClaimed(true);
      }}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!busy) action();
      }}
      style={({ pressed }) => [
        styles.button,
        selected && styles.selected,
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
      <Text
        style={[
          styles.label,
          { color: primary ? palette.onAccent : palette.text },
          primary && { fontWeight: "700" },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function IconButton({
  icon,
  label,
  action,
  disabled = false,
  active = false,
}: {
  icon: IconName;
  label: string;
  action: () => void;
  disabled?: boolean;
  active?: boolean;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={action}
      style={({ pressed }) => [
        styles.iconButton,
        active && { backgroundColor: palette.accentSoft },
        focused && styles.iconFocused,
        pressed && styles.pressed,
        disabled && styles.disabled,
      ]}
    >
      <Icon
        name={icon}
        size={20}
        color={active ? palette.accent : focused ? palette.text : palette.muted}
      />
    </Pressable>
  );
}

function createStyles(theme: Theme) {
  const palette = themePalette(theme);
  const metrics = themeMetrics(theme);
  const controlHeight = Platform.isTV ? 40 : metrics.controlHeight;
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
    heading: { color: palette.text, fontFamily, ...textStyles.title, marginVertical: 16 },
    section: { color: palette.text, fontFamily, ...textStyles.section },
    input: {
      borderWidth: 1,
      borderColor: palette.hairlineStrong,
      color: palette.text,
      backgroundColor: palette.field,
      fontFamily,
      ...textStyles.body,
      paddingHorizontal: 14,
      paddingVertical: 8,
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
      paddingHorizontal: 16,
      paddingVertical: 8,
      borderRadius: metrics.radius,
      backgroundColor: palette.control,
      borderWidth: 1,
      borderColor: palette.hairlineStrong,
      margin: 4,
    },
    primary: {
      backgroundColor: palette.accent,
      borderColor: palette.accent,
      borderRadius: 999,
      paddingHorizontal: 22,
    },
    primaryFocused: { borderColor: palette.text },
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
