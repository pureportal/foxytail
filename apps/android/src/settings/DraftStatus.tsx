import { View } from "react-native";
import { Button, useStyles } from "../controls";
import { Text } from "../ThemedText";

export function DraftStatus({
  dirty,
  saved,
  busy,
  discard,
}: {
  dirty: boolean;
  saved: boolean;
  busy: boolean;
  discard: () => void;
}) {
  const styles = useStyles();
  return (
    <View style={{ justifyContent: "center" }}>
      <Button title="Discard changes" hidden={!dirty} disabled={busy} action={discard} />
      {saved && !dirty && (
        <Text
          accessibilityLiveRegion="polite"
          style={[styles.muted, { position: "absolute", left: 12 }]}
        >
          Saved
        </Text>
      )}
    </View>
  );
}
