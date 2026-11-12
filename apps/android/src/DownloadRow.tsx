import { Text } from "./ThemedText";
import { View } from "react-native";
import { downloadStatus } from "@foxytail/features";
import type { Download, Library } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";

export function DownloadRow({
  download,
  history,
  libraries,
  canImport,
  busy,
  action,
  review,
  importFile,
}: {
  download: Download;
  history: boolean;
  libraries: Library[];
  canImport: boolean;
  busy: boolean;
  action: (action: "pause" | "resume" | "cancel" | "retry") => void;
  review: () => void;
  importFile: () => void;
}) {
  const styles = useStyles();
  const importable =
    history &&
    download.status === "Completed" &&
    canImport &&
    [null, "validating", "needs_attention"].includes(download.import_state ?? null);
  return (
    <View style={styles.item}>
      <Text accessibilityRole="header" style={styles.heading}>
        {download.title}
      </Text>
      <Text style={styles.text}>{downloadStatus(download)}</Text>
      {download.percentage != null && (
        <Text
          accessibilityRole="progressbar"
          accessibilityLabel={`${download.title} download progress`}
          accessibilityValue={{ min: 0, max: 100, now: download.percentage }}
          style={styles.text}
        >
          {download.percentage.toFixed(0)}%
        </Text>
      )}
      {importable && (
        <>
          {!libraries.length && <Text style={styles.text}>No matching managed library.</Text>}
          <Button
            title={download.import_state === "needs_attention" ? "Retry import" : "Import download"}
            disabled={busy || !libraries.length}
            action={importFile}
          />
        </>
      )}
      {history && download.import_state === "needs_attention" && (
        <Button title="Review import" disabled={busy || !libraries.length} action={review} />
      )}
      {history ? (
        download.status === "Failed" && (
          <Button title="Retry download" disabled={busy} action={() => action("retry")} />
        )
      ) : (
        <View style={styles.row}>
          <Button
            title={download.status === "Paused" ? "Resume download" : "Pause download"}
            disabled={busy}
            action={() => action(download.status === "Paused" ? "resume" : "pause")}
          />
          <Button title="Cancel download" disabled={busy} action={() => action("cancel")} />
        </View>
      )}
    </View>
  );
}
