import { useEffect, useRef, useState } from "react";
import { Platform, Pressable, TVFocusGuideView, View, useTVEventHandler } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { IconButton } from "./controls";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const repeatInterval = 70;
const commitDelay = 250;
const accelerateAfter = 12;
const fastSteps = 5;

export function Stepper({
  label,
  value,
  minimum,
  maximum,
  step = 1,
  format = String,
  change,
  mark,
  immediate = false,
  submit,
  preferredFocus = false,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  step?: number;
  format?: (value: number) => string;
  change: (value: number) => void;
  mark?: string;
  immediate?: boolean;
  submit?: () => void;
  preferredFocus?: boolean;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const [focused, setFocused] = useState(false);
  const [pending, setPending] = useState<number | null>(null);
  const latest = useRef(value);
  const commitTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const repeatTimer = useRef<ReturnType<typeof setInterval> | undefined>(undefined);
  const shown = pending ?? value;
  latest.current = shown;
  const stopRepeat = () => clearInterval(repeatTimer.current);
  useEffect(
    () => () => {
      clearTimeout(commitTimer.current);
      stopRepeat();
    },
    [],
  );
  const nudge = (steps: number) => {
    const next = Math.min(maximum, Math.max(minimum, latest.current + steps * step));
    if (next === latest.current) return;
    latest.current = next;
    if (immediate) return change(next);
    setPending(next);
    clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(() => {
      change(next);
      setPending(null);
    }, commitDelay);
  };
  useTVEventHandler((event) => {
    if (!focused) return;
    const direction =
      event.eventType === "left" || event.eventType === "longLeft"
        ? -1
        : event.eventType === "right" || event.eventType === "longRight"
          ? 1
          : 0;
    if (!direction) return;
    if (event.eventType === "left" || event.eventType === "right") return nudge(direction);
    stopRepeat();
    if (Number(event.eventKeyAction) !== 0) return;
    const spacious = (maximum - minimum) / step > accelerateAfter * fastSteps;
    let repeats = 0;
    repeatTimer.current = setInterval(() => {
      repeats += 1;
      nudge(direction * (spacious && repeats > accelerateAfter ? fastSteps : 1));
    }, repeatInterval);
  });
  const display = (
    <Text
      style={[
        textStyles.label,
        {
          minWidth: 72,
          textAlign: "center",
          color: palette.text,
          fontVariant: ["tabular-nums"],
        },
      ]}
    >
      {format(shown)}
    </Text>
  );
  const marker = mark && (
    <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: mark }} />
  );
  if (!Platform.isTV)
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        {marker}
        <Text style={[textStyles.label, { flex: 1, color: palette.text }]}>{label}</Text>
        <IconButton
          icon="arrowDown"
          label={`Decrease ${label}`}
          disabled={shown <= minimum}
          action={() => nudge(-1)}
        />
        {display}
        <IconButton
          icon="arrowUp"
          label={`Increase ${label}`}
          disabled={shown >= maximum}
          action={() => nudge(1)}
        />
      </View>
    );
  const arrow = (direction: -1 | 1, enabled: boolean) => (
    <Icon
      name={direction < 0 ? "chevronLeft" : "chevronRight"}
      size={18}
      color={focused && enabled ? palette.accent : palette.hairlineStrong}
    />
  );
  return (
    <TVFocusGuideView trapFocusLeft trapFocusRight>
      <Pressable
        accessibilityRole="adjustable"
        accessibilityLabel={label}
        accessibilityValue={{
          min: minimum,
          max: maximum,
          now: shown,
          text: format(shown),
        }}
        hasTVPreferredFocus={preferredFocus}
        onPress={submit}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          stopRepeat();
        }}
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          minHeight: 44,
          paddingHorizontal: 14,
          borderRadius: metrics.radius,
          borderWidth: 1,
          borderColor: palette.hairline,
          backgroundColor: focused ? palette.surfaceHover : palette.surface,
          outlineColor: palette.accent,
          outlineStyle: "solid",
          outlineWidth: focused ? 2 : 0,
          outlineOffset: 2,
        }}
      >
        {marker}
        <Text
          style={[textStyles.label, { flex: 1, color: focused ? palette.text : palette.muted }]}
        >
          {label}
        </Text>
        {arrow(-1, shown > minimum)}
        {display}
        {arrow(1, shown < maximum)}
      </Pressable>
    </TVFocusGuideView>
  );
}

export function OptionStepper<Value>({
  label,
  options,
  value,
  change,
  preferredFocus,
}: {
  label: string;
  options: readonly { id: Value; label: string }[];
  value: NoInfer<Value>;
  change: (value: Value) => void;
  preferredFocus?: boolean;
}) {
  return (
    <Stepper
      label={label}
      value={Math.max(
        0,
        options.findIndex((option) => option.id === value),
      )}
      minimum={0}
      maximum={options.length - 1}
      format={(index) => options[index]!.label}
      change={(index) => change(options[index]!.id)}
      preferredFocus={preferredFocus}
    />
  );
}
