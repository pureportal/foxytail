import { useState } from "react";
import { Platform, View } from "react-native";
import type { ActiveStream, ServerLoad } from "@foxytail/contracts";
import {
  deviceClientLabel,
  formatBitrate,
  streamHints,
  streamLabel,
  trackDuration,
} from "@foxytail/features";
import { useStyles } from "../controls";
import { Icon } from "../Icon";
import { usePalette } from "../palette";
import { ProgressBar } from "../ProgressBar";
import { Text } from "../ThemedText";

function resolution(width?: number | null, height?: number | null) {
  return width && height ? `${width}×${height}` : null;
}

function streamFacts({ record, output, encoding, telemetry }: ActiveStream) {
  const lead =
    encoding?.state === "building" && encoding.encodedUntil != null
      ? encoding.encodedUntil - record.position
      : null;
  const dropped = record.frames ? record.droppedFrames / record.frames : null;
  const facts: [string, string | null][] = [
    ["Player", deviceClientLabel(telemetry?.player)],
    ["Picture", resolution(telemetry?.width, telemetry?.height)],
    [
      "Output",
      record.mode === "direct"
        ? null
        : [resolution(output.width, output.height), formatBitrate(output.videoBitrate)]
            .filter(Boolean)
            .join(" · "),
    ],
    [
      "Conversion",
      encoding?.state === "building" && encoding.speed != null
        ? [
            `${encoding.speed.toFixed(2)}×`,
            encoding.fps != null ? `${Math.round(encoding.fps)} fps` : null,
            lead != null ? `${trackDuration(Math.max(0, lead))} ahead` : null,
          ]
            .filter(Boolean)
            .join(" · ")
        : encoding?.state === "ready"
          ? "Finished"
          : null,
    ],
    ["Bandwidth", telemetry?.bandwidth != null ? formatBitrate(telemetry.bandwidth) : null],
    ["Stream", telemetry?.bitrate != null ? formatBitrate(telemetry.bitrate) : null],
    ["Buffer", telemetry?.bufferMs != null ? `${(telemetry.bufferMs / 1000).toFixed(1)} s` : null],
    [
      "Request latency",
      telemetry?.latencyMs != null ? `${Math.round(telemetry.latencyMs)} ms` : null,
    ],
    [
      "Startup",
      telemetry?.startupMs != null ? `${(telemetry.startupMs / 1000).toFixed(1)} s` : null,
    ],
    [
      "Decoder",
      telemetry?.decoder === "hardware"
        ? "Hardware"
        : telemetry?.decoder === "software"
          ? "Software"
          : null,
    ],
    ["Device CPU", telemetry?.cpu != null ? `${Math.round(telemetry.cpu * 100)}%` : null],
    [
      "Waiting",
      record.stalls ? `${record.stalls}× · ${(record.stallMs / 1000).toFixed(1)} s` : null,
    ],
    [
      "Dropped frames",
      dropped != null && record.droppedFrames
        ? `${record.droppedFrames} (${(dropped * 100).toFixed(1)}%)`
        : null,
    ],
  ];
  return facts.filter((fact): fact is [string, string] => fact[1] !== null && fact[1] !== "");
}

export function ActivityStream({ stream, server }: { stream: ActiveStream; server: ServerLoad }) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { record, telemetry } = stream;
  const hints = streamHints(stream, server);
  const facts = streamFacts(stream);
  const state = telemetry?.paused ? "Paused" : streamLabel(record.mode);
  return (
    <View
      focusable={Platform.isTV}
      accessible
      accessibilityLabel={`${record.title}, ${state}, ${record.viewers.join(", ")} on ${record.deviceName}`}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        styles.item,
        { gap: 8 },
        hints.length > 0 && { borderColor: palette.danger },
        focused && styles.focused,
      ]}
    >
      <View style={[styles.row, { justifyContent: "space-between", gap: 8 }]}>
        <View style={{ flexShrink: 1, gap: 2 }}>
          <Text style={styles.label}>{record.title}</Text>
          {record.context && <Text style={styles.muted}>{record.context}</Text>}
        </View>
        <View style={[styles.row, { gap: 6 }]}>
          <Icon name={telemetry?.paused ? "pause" : "play"} size={16} color={palette.muted} />
          <Text style={styles.muted}>{state}</Text>
        </View>
      </View>
      <View style={[styles.row, { gap: 6 }]}>
        <Icon name="users" size={16} color={palette.muted} />
        <Text style={styles.muted}>{record.viewers.join(", ")}</Text>
        <Icon name="devices" size={16} color={palette.muted} />
        <Text style={styles.muted}>{record.deviceName}</Text>
      </View>
      <View style={[styles.row, { gap: 8, flexWrap: "nowrap" }]}>
        <View style={{ flex: 1 }}>
          <ProgressBar value={record.duration ? record.position / record.duration : 0} />
        </View>
        <Text style={[styles.muted, { fontVariant: ["tabular-nums"] }]}>
          {trackDuration(record.position)}
          {record.duration ? ` / ${trackDuration(record.duration)}` : ""}
        </Text>
      </View>
      {facts.length > 0 && (
        <View style={[styles.row, { columnGap: 12, rowGap: 6 }]}>
          {facts.map(([label, value]) => (
            <View key={label} style={{ gap: 2, width: 140 }}>
              <Text numberOfLines={1} style={styles.muted}>
                {label}
              </Text>
              <Text numberOfLines={1} style={[styles.text, { fontVariant: ["tabular-nums"] }]}>
                {value}
              </Text>
            </View>
          ))}
        </View>
      )}
      {hints.map((hint) => (
        <View key={hint.code} style={[styles.row, { gap: 6 }]}>
          <Icon name="warning" size={16} color={palette.danger} />
          <Text style={[styles.text, { color: palette.danger }]}>{hint.label}</Text>
          {hint.detail && <Text style={styles.muted}>{hint.detail}</Text>}
        </View>
      ))}
    </View>
  );
}
