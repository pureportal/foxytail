import { useEffect, useState } from "react";
import { catalog_purge_removed_titles, catalog_removed_titles, type Api } from "@foxytail/sdk";
import { showDialog } from "../../ConfirmDialog";
import { ActionRow, Button, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import type { Run } from "./actions";

export function RemovedTitles({ api, revision, run }: { api: Api; revision: unknown; run: Run }) {
  const styles = useStyles();
  const [count, setCount] = useState(0);
  useEffect(() => {
    let disposed = false;
    void run(async () => {
      const removed = await catalog_removed_titles(api);
      if (!disposed) setCount(removed.count);
    });
    return () => {
      disposed = true;
    };
  }, [api, run, revision]);
  if (count === 0) return null;
  const label = `${count} removed ${count === 1 ? "title" : "titles"}`;
  const purge = () =>
    showDialog(
      "Delete",
      `Watched states, favorites, watchlist and collection entries of ${label} will be deleted permanently.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              await catalog_purge_removed_titles(api);
              setCount(0);
            }),
        },
      ],
    );
  return (
    <ActionRow>
      <Text style={styles.muted}>{label}</Text>
      <Button destructive title="Delete" icon="trash" label={`Delete ${label}`} action={purge} />
    </ActionRow>
  );
}
