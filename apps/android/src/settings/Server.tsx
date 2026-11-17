import { ScrollView } from "react-native";
import type { Api } from "@foxytail/sdk";
import { listEndPadding, useStyles } from "../controls";
import { ConnectionDetails } from "./ConnectionDetails";
import { PlaybackCache } from "./PlaybackCache";

export function ServerSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { gap: 28, paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <ConnectionDetails api={api} run={run} />
      <PlaybackCache api={api} run={run} />
    </ScrollView>
  );
}
