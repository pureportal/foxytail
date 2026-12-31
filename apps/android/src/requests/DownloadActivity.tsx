import { useState } from "react";
import { Platform, Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { downloadActivity, requestTransfer } from "@foxytail/features";
import type { MediaRequest } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { DiscoverImage } from "../DiscoverImage";
import { Text } from "../ThemedText";
import { usePalette } from "../palette";
import { useTheme } from "../ThemeProvider";
import { textStyles } from "../typography";
import { StatusPill, TransferFacts, toneColor } from "./RequestProgress";

function CurrentDownload({
  api,
  request,
  open,
}: {
  api: Api;
  request: ReturnType<typeof downloadActivity>["current"][number];
  open: () => void;
}) {
  const palette = usePalette();
  const { theme } = useTheme();
  const [focused, setFocused] = useState(false);
  const { progress } = request;
  const color = toneColor(palette, progress.tone);
  const poster = Platform.isTV ? 46 : 52;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${request.request.title}, ${progress.label}`}
      onPress={open}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
        padding: 8,
        borderRadius: themeMetrics(theme).radius,
        backgroundColor: focused || pressed ? palette.surfaceHover : "transparent",
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
      })}
    >
      <View
        style={{
          width: poster,
          height: poster * 1.5,
          borderRadius: 6,
          overflow: "hidden",
          backgroundColor: palette.raised,
        }}
      >
        <DiscoverImage
          api={api}
          file={request.request.poster}
          size="w185"
          style={{ width: "100%", height: "100%" }}
        />
      </View>
      <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
        <Text numberOfLines={1} style={[textStyles.label, { color: palette.text }]}>
          {request.request.title}
        </Text>
        <StatusPill
          tone={progress.tone}
          label={progress.label}
          percentage={progress.tone === "working" ? null : progress.percentage}
        />
        <View
          style={{
            height: 4,
            borderRadius: 2,
            overflow: "hidden",
            backgroundColor: palette.hairlineStrong,
          }}
        >
          <View
            style={{
              width: `${progress.percentage ?? 0}%`,
              height: "100%",
              backgroundColor: color,
            }}
          />
        </View>
        <View style={{ minHeight: textStyles.small.lineHeight }}>
          {progress.tone === "active" && (
            <TransferFacts facts={requestTransfer(request.request.download)} />
          )}
        </View>
      </View>
    </Pressable>
  );
}

function QueueCount({ color, label, count }: { color: string; label: string; count: number }) {
  const palette = usePalette();
  return (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: `${color}1f`,
      }}
    >
      <View style={{ width: 7, height: 7, borderRadius: 7, backgroundColor: color }} />
      <Text style={[textStyles.small, { color: palette.text, fontWeight: "600" }]}>{label}</Text>
      <Text style={[textStyles.small, { color: palette.muted, fontVariant: ["tabular-nums"] }]}>
        {count}
      </Text>
    </View>
  );
}

export function DownloadActivity({
  api,
  requests,
  reveal,
}: {
  api: Api;
  requests: MediaRequest[];
  reveal: (request: MediaRequest) => void;
}) {
  const palette = usePalette();
  const { theme } = useTheme();
  const activity = downloadActivity(requests);
  if (!activity.current.length && !activity.queued && !activity.blocked) return null;
  return (
    <View
      accessibilityLabel="Downloads"
      style={{
        gap: 8,
        padding: 8,
        marginVertical: 8,
        borderRadius: themeMetrics(theme).panelRadius,
        borderWidth: 1,
        borderColor: activity.blocked ? `${palette.warning}66` : palette.hairline,
        backgroundColor: palette.surface,
      }}
    >
      {activity.current.map((current) => (
        <CurrentDownload
          key={current.request.id}
          api={api}
          request={current}
          open={() => reveal(current.request)}
        />
      ))}
      {(activity.queued > 0 || activity.blocked) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, padding: 4 }}>
          {activity.blocked && (
            <QueueCount
              color={palette.warning}
              label={activity.blocked.label}
              count={activity.blocked.count}
            />
          )}
          {activity.queued > 0 && (
            <QueueCount color={palette.muted} label="Waiting in line" count={activity.queued} />
          )}
        </View>
      )}
    </View>
  );
}
