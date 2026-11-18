import { Alert, View } from "react-native";
import { speech_update, type Api } from "@foxytail/sdk";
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
    Alert.alert(
      "Voice input",
      enabled ? speechDownloadNotice(status) : speechRemovalNotice,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: enabled ? "Download" : "Turn off",
          style: enabled ? "default" : "destructive",
          onPress: () =>
            void run(async () => {
              await speech_update(api, { enabled });
              await refresh();
            }),
        },
      ],
      { cancelable: true },
    );
  return (
    <View style={[styles.row, { gap: 12 }]}>
      <Check label="Voice input" value={speechEnabled(status)} change={change} />
      {label && (
        <Text
          style={[
            styles.muted,
            { color: status.state === "failed" ? palette.danger : palette.muted },
          ]}
        >
          {label}
        </Text>
      )}
    </View>
  );
}
