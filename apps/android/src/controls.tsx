import { Text } from "./ThemedText";
import { useMemo } from "react";
import { useTheme } from "./ThemeProvider";
import { accentText, themeMetrics } from "@foxytail/design";
import { useState } from "react";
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

export function Input({ style, onFocus, onBlur, ...props }: TextInputProps) {
  const styles = useStyles();
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <TextInput
      {...props}
      style={[styles.input, style, focused && styles.focused]}
      placeholderTextColor={theme.colors.muted}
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

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  const styles = useStyles();
  return (
    <View>
      <Text style={styles.text}>{label}</Text>
      <Input accessibilityLabel={label} {...props} />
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
  const { theme } = useTheme();
  return (
    <View style={styles.row}>
      <Switch
        accessibilityLabel={label}
        value={value}
        onValueChange={change}
        disabled={disabled}
        trackColor={{ false: theme.colors.border, true: theme.colors.accent }}
        thumbColor={value ? theme.colors.accent : theme.colors.muted}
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
}: {
  title: string;
  action: () => void;
  disabled?: boolean;
  selected?: boolean;
  busy?: boolean;
  label?: string;
  primary?: boolean;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label ?? title}
      accessibilityState={{ disabled: disabled || busy, selected, busy }}
      disabled={disabled || busy}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!busy) action();
      }}
      style={({ pressed }) => [
        styles.button,
        primary && { backgroundColor: theme.colors.accent },
        selected && styles.selected,
        focused && styles.focused,
        focused && primary && { borderColor: theme.colors.text },
        pressed && styles.pressed,
        (disabled || busy) && styles.disabled,
      ]}
    >
      {busy && (
        <ActivityIndicator
          size="small"
          color={primary ? accentText(theme.colors.accent) : theme.colors.accent}
        />
      )}
      <Text
        style={[
          styles.text,
          { fontWeight: "600" },
          primary && { color: accentText(theme.colors.accent) },
        ]}
      >
        {title}
      </Text>
    </Pressable>
  );
}

export function useStyles() {
  const { theme } = useTheme();
  return useMemo(
    () =>
      StyleSheet.create({
        text: {
          color: theme.colors.text,
          fontSize: Platform.isTV ? 20 : 16,
          lineHeight: Platform.isTV ? 28 : 24,
        },
        error: { color: theme.colors.danger, fontSize: 18 },
        heading: {
          color: theme.colors.text,
          fontSize: Platform.isTV ? 30 : 24,
          fontWeight: "700",
          marginVertical: 16,
        },
        input: {
          borderWidth: 2,
          borderColor: theme.colors.border,
          color: theme.colors.text,
          backgroundColor: theme.colors.background,
          padding: 12,
          borderRadius: themeMetrics(theme).radius,
          minWidth: 0,
          minHeight: 48,
          marginVertical: 8,
        },
        button: {
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          minHeight: Platform.isTV ? 56 : themeMetrics(theme).controlHeight,
          padding: 11,
          borderRadius: themeMetrics(theme).radius,
          backgroundColor: theme.colors.raised,
          margin: 4,
          borderWidth: 3,
          borderColor: "transparent",
        },
        selected: { backgroundColor: theme.colors.raised, borderColor: theme.colors.accent },
        focused: { borderColor: theme.colors.accent },
        pressed: { opacity: 0.78 },
        disabled: { opacity: 0.5 },
        row: { flexDirection: "row", flexWrap: "wrap", alignItems: "center" },
        item: {
          padding: themeMetrics(theme).padding,
          marginVertical: 6,
          backgroundColor: theme.colors.surface,
          borderRadius: themeMetrics(theme).panelRadius,
        },
        form: { gap: 12 },
      }),
    [theme],
  );
}
