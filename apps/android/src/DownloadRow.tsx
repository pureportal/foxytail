import { Platform, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import {
  downloadDetails,
  downloadStatus,
  downloadTone,
  requestScopeLabel,
  type DownloadTone,
} from "@foxytail/features";
import type { Download, Library, MediaRequest } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { Text } from "./ThemedText";
import { ActionRow, Button, useStyles } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { usePalette, type Palette } from "./palette";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

const measurable: readonly DownloadTone[] = ["active", "paused", "waiting", "stale"];
const notesHeight = textStyles.small.lineHeight * (Platform.isTV ? 1 : 2);

function toneColor(palette: Palette, tone: DownloadTone) {
  switch (tone) {
    case "active":
      return palette.accent;
    case "processing":
      return palette.text;
    case "done":
      return palette.success;
    case "failed":
      return palette.danger;
    case "stale":
      return palette.warning;
    default:
      return palette.muted;
  }
}

export function DownloadRow({
  api,
  download,
  request,
  history,
  libraries,
  busy,
  action,
  review,
  importFile,
}: {
  api: Api;
  download: Download;
  request: MediaRequest | undefined;
  history: boolean;
  libraries: Library[];
  busy: boolean;
  action: (action: "pause" | "resume" | "cancel" | "retry") => void;
  review: () => void;
  importFile: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  const tone = downloadTone(download);
  const color = toneColor(palette, tone);
  const percentage = measurable.includes(tone) ? (download.percentage ?? 0) : null;
  const detail = request ? (requestScopeLabel(request.scope) ?? request.year) : null;
  const details = downloadDetails(download).join("  ·  ");
  const importable =
    history &&
    download.status === "Completed" &&
    [null, "validating", "needs_attention"].includes(download.importState ?? null);
  const poster = Platform.isTV ? 48 : 56;
  return (
    <View
      style={{
        gap: 10,
        padding: metrics.padding,
        marginVertical: 6,
        borderRadius: metrics.panelRadius,
        borderWidth: 1,
        borderColor: tone === "failed" ? `${palette.danger}66` : palette.hairline,
        backgroundColor: palette.surface,
      }}
    >
      <View style={{ flexDirection: "row", gap: 12 }}>
        <View
          style={{
            width: poster,
            height: poster * 1.5,
            borderRadius: metrics.radius,
            overflow: "hidden",
            backgroundColor: palette.raised,
          }}
        >
          <DiscoverImage
            api={api}
            file={request?.poster}
            size="w185"
            style={{ width: "100%", height: "100%" }}
          />
        </View>
        <View style={{ flex: 1, gap: 6, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text
                accessibilityRole="header"
                numberOfLines={2}
                style={[textStyles.label, { color: palette.text }]}
              >
                {download.title}
              </Text>
              {detail != null && (
                <Text style={[textStyles.small, { color: palette.muted }]}>{detail}</Text>
              )}
            </View>
            <Text
              style={[
                textStyles.small,
                {
                  color,
                  minWidth: Platform.isTV ? 88 : 108,
                  fontWeight: "700",
                  textAlign: "center",
                  paddingHorizontal: 10,
                  paddingVertical: 2,
                  borderRadius: 999,
                  backgroundColor: `${color}22`,
                },
              ]}
            >
              {downloadStatus(download)}
            </Text>
          </View>
          {!history && (
            <View
              accessibilityRole="progressbar"
              accessibilityLabel={`${download.title} download progress`}
              accessibilityValue={
                percentage === null ? undefined : { min: 0, max: 100, now: Math.floor(percentage) }
              }
              style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
            >
              <View
                style={{
                  flex: 1,
                  height: 5,
                  borderRadius: 3,
                  overflow: "hidden",
                  backgroundColor: palette.hairlineStrong,
                }}
              >
                <View
                  style={{
                    width: `${percentage ?? 100}%`,
                    height: "100%",
                    backgroundColor: percentage === null ? palette.hairlineStrong : color,
                  }}
                />
              </View>
              <Text
                style={[
                  textStyles.small,
                  {
                    minWidth: 40,
                    textAlign: "right",
                    color: palette.text,
                    fontVariant: ["tabular-nums"],
                  },
                ]}
              >
                {percentage !== null && percentage > 0 ? `${Math.floor(percentage)}%` : ""}
              </Text>
            </View>
          )}
          <View style={{ minHeight: notesHeight }}>
            {details !== "" && (
              <Text
                style={[textStyles.small, { color: palette.muted, fontVariant: ["tabular-nums"] }]}
              >
                {details}
              </Text>
            )}
            {download.error && (
              <Text style={[textStyles.small, { color: palette.danger }]}>{download.error}</Text>
            )}
          </View>
        </View>
      </View>
      {importable && !libraries.length && <Text style={styles.muted}>No matching library.</Text>}
      <ActionRow>
        {importable && (
          <Button
            title={download.importState === "needs_attention" ? "Retry import" : "Import download"}
            disabled={busy || !libraries.length}
            action={importFile}
          />
        )}
        {history && download.importState === "needs_attention" && (
          <Button title="Review import" disabled={busy || !libraries.length} action={review} />
        )}
        {history ? (
          download.status === "Failed" && (
            <Button title="Retry download" disabled={busy} action={() => action("retry")} />
          )
        ) : (
          <>
            <Button
              title={download.status === "Paused" ? "Resume download" : "Pause download"}
              icon={download.status === "Paused" ? "play" : "pause"}
              disabled={busy}
              action={() => action(download.status === "Paused" ? "resume" : "pause")}
            />
            <Button
              title="Cancel download"
              destructive
              disabled={busy}
              action={() => action("cancel")}
            />
          </>
        )}
      </ActionRow>
    </View>
  );
}
