import { useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, Platform, View } from "react-native";
import {
  requestAssistantNote,
  requestProgress,
  requestStages,
  requestTransfer,
  type RequestTone,
} from "@foxytail/features";
import type { MediaRequest } from "@foxytail/contracts";
import { Text } from "../ThemedText";
import { usePalette, type Palette } from "../palette";
import { textStyles } from "../typography";

const noteHeight = textStyles.small.lineHeight * (Platform.isTV ? 1 : 2);

export function toneColor(palette: Palette, tone: RequestTone) {
  switch (tone) {
    case "active":
      return palette.accent;
    case "blocked":
      return palette.warning;
    case "attention":
      return palette.danger;
    case "done":
      return palette.success;
    case "working":
      return palette.text;
    default:
      return palette.muted;
  }
}

export function Pulse({ color, active }: { color: string; active: boolean }) {
  const opacity = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!active) return;
    let loop: Animated.CompositeAnimation | null = null;
    let cancelled = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (reduced || cancelled) return;
      loop = Animated.loop(
        Animated.sequence([
          Animated.timing(opacity, { toValue: 0.3, duration: 700, useNativeDriver: true }),
          Animated.timing(opacity, { toValue: 1, duration: 700, useNativeDriver: true }),
        ]),
      );
      loop.start();
    });
    return () => {
      cancelled = true;
      loop?.stop();
      opacity.setValue(1);
    };
  }, [active, opacity]);
  const size = Platform.isTV ? 7 : 8;
  return (
    <Animated.View
      style={{ width: size, height: size, borderRadius: size, backgroundColor: color, opacity }}
    />
  );
}

export function StatusPill({
  tone,
  label,
  percentage,
}: {
  tone: RequestTone;
  label: string;
  percentage: number | null;
}) {
  const palette = usePalette();
  const color = toneColor(palette, tone);
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        alignSelf: "flex-start",
        gap: 8,
        paddingHorizontal: 10,
        paddingVertical: Platform.isTV ? 2 : 4,
        borderRadius: 999,
        backgroundColor: `${color}22`,
      }}
    >
      <Pulse color={color} active={tone === "active" || tone === "working"} />
      <Text style={[textStyles.label, { color: tone === "idle" ? palette.text : color }]}>
        {label}
      </Text>
      {percentage !== null && (
        <Text style={[textStyles.label, { color: palette.text, fontVariant: ["tabular-nums"] }]}>
          {Math.round(percentage)}%
        </Text>
      )}
    </View>
  );
}

export function TransferFacts({ facts }: { facts: string[] }) {
  const palette = usePalette();
  if (!facts.length) return null;
  return (
    <Text style={[textStyles.small, { color: palette.muted, fontVariant: ["tabular-nums"] }]}>
      {facts.join("  ·  ")}
    </Text>
  );
}

function Steps({
  step,
  tone,
  percentage,
}: {
  step: number;
  tone: RequestTone;
  percentage: number | null;
}) {
  const palette = usePalette();
  const color = toneColor(palette, tone);
  const finished = tone === "done";
  return (
    <View style={{ flexDirection: "row", gap: 6 }}>
      {requestStages.map((stage, index) => {
        const done = finished || index < step;
        const current = !finished && index === step;
        const fill = done ? 1 : current ? Math.max(0.12, (percentage ?? 0) / 100) : 0;
        return (
          <View key={stage} style={{ flex: 1, gap: 4 }}>
            <View
              style={{
                height: Platform.isTV ? 4 : 5,
                borderRadius: 3,
                overflow: "hidden",
                backgroundColor: palette.hairlineStrong,
              }}
            >
              <View
                style={{
                  width: `${fill * 100}%`,
                  height: "100%",
                  backgroundColor: done ? palette.success : color,
                }}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[
                textStyles.small,
                !Platform.isTV && { fontSize: 12, lineHeight: 16 },
                {
                  color: current ? palette.text : palette.muted,
                  opacity: done || current ? 1 : 0.6,
                },
              ]}
            >
              {stage}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

export function RequestProgressView({ request }: { request: MediaRequest }) {
  const palette = usePalette();
  const progress = requestProgress(request);
  const note = requestAssistantNote(request);
  const closed = request.status === "cancelled" || request.status === "rejected";
  const measured = progress.tone === "active" || progress.tone === "paused";
  const changing = !closed && progress.tone !== "done";
  return (
    <View style={{ gap: 8 }}>
      <StatusPill
        tone={progress.tone}
        label={progress.label}
        percentage={measured ? progress.percentage : null}
      />
      {!closed && (
        <Steps
          step={progress.step}
          tone={progress.tone}
          percentage={measured ? progress.percentage : null}
        />
      )}
      {(changing || progress.detail) && (
        <View style={changing && { minHeight: noteHeight }}>
          {progress.tone === "active" && (
            <TransferFacts facts={requestTransfer(request.download)} />
          )}
          {progress.detail && (
            <Text style={[textStyles.small, { color: palette.muted }]}>{progress.detail}</Text>
          )}
        </View>
      )}
      {note && <Text style={[textStyles.small, { color: palette.accent }]}>{note}</Text>}
    </View>
  );
}
