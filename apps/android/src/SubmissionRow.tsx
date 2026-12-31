import { Platform, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { ApiError, type Api } from "@foxytail/sdk";
import { message, requestScopeLabel, submissionStatus } from "@foxytail/features";
import type { MediaRequest, components } from "@foxytail/contracts";
import { Text } from "./ThemedText";
import { Button, useStyles } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { Pulse } from "./requests/RequestProgress";
import { usePalette } from "./palette";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

export function SubmissionRow({
  api,
  submission,
  request,
  busy,
  resume,
  cancel,
  cancelRequest,
}: {
  api: Api;
  submission: components["schemas"]["SubmissionStatus"];
  request: MediaRequest | undefined;
  busy: boolean;
  resume: () => void;
  cancel: () => void;
  cancelRequest: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  const detail = request ? (requestScopeLabel(request.scope) ?? request.year) : null;
  const failed = Boolean(submission.errorCode);
  const poster = Platform.isTV ? 48 : 56;
  return (
    <View
      style={{
        gap: 10,
        padding: metrics.padding,
        marginVertical: 6,
        borderRadius: metrics.panelRadius,
        borderWidth: 1,
        borderColor: failed ? `${palette.danger}66` : palette.hairline,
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
          <Text
            accessibilityRole="header"
            numberOfLines={2}
            style={[textStyles.label, { color: palette.text }]}
          >
            {submission.title}
          </Text>
          {detail != null && (
            <Text style={[textStyles.small, { color: palette.muted }]}>{detail}</Text>
          )}
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Pulse color={palette.text} active={!failed} />
            <Text style={[textStyles.small, { color: palette.text }]}>
              {submissionStatus(submission)}
            </Text>
          </View>
          <Text
            style={[
              textStyles.small,
              { minHeight: textStyles.small.lineHeight, color: palette.danger },
            ]}
          >
            {submission.errorCode ? message(new ApiError(submission.errorCode, 502)) : ""}
          </Text>
        </View>
      </View>
      <View style={styles.actions}>
        {request?.status === "needs_attention" && (
          <Button title="Resume request" disabled={busy} action={resume} />
        )}
        {request?.status === "needs_attention" && (
          <Button title="Cancel request" destructive disabled={busy} action={cancelRequest} />
        )}
        {submission.status === "pending_submission" && (
          <Button title="Cancel submission" destructive disabled={busy} action={cancel} />
        )}
      </View>
    </View>
  );
}
