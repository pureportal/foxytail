import { showDialog } from "./ConfirmDialog";
import { View } from "react-native";
import { update_speech_settings, type Api } from "@foxytail/sdk";
import {
  speechDownloadNotice,
  speechEnabled,
  speechRemovalNotice,
  speechStatusLabel,
  type SpeechStatus,
} from "@foxytail/features";
import { Check, useStyles } from "./controls";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";

export function VoiceInput({
  api,
  run,
  status,
  refresh,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  status: SpeechStatus;
  refresh: () => Promise<void>;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const label = speechStatusLabel(status);
  const change = (enabled: boolean) =>
    showDialog("Voice input", enabled ? speechDownloadNotice(status) : speechRemovalNotice, [
      { text: "Cancel", style: "cancel" },
      {
        text: enabled ? "Download" : "Turn off",
        style: enabled ? "default" : "destructive",
        onPress: () =>
          void run(async () => {
            await update_speech_settings(api, { enabled });
            await refresh();
          }),
      },
    ]);
  return (
    <View style={[styles.row, { flexWrap: "nowrap", gap: 12 }]}>
      <Check label="Voice input" value={speechEnabled(status)} change={change} />
      {label && (
        <Text
          numberOfLines={2}
          style={[
            styles.muted,
            {
              flex: 1,
              color: status.state === "failed" ? palette.danger : palette.muted,
              fontVariant: ["tabular-nums"],
            },
          ]}
        >
          {label}
        </Text>
      )}
    </View>
  );
}
