import { useEffect, useState } from "react";
import { View } from "react-native";
import {
  artwork_refresh_all,
  artwork_refresh_status,
  artwork_refresh_update,
  type Api,
} from "@foxytail/sdk";
import { artworkRefreshIntervals, type ArtworkRefreshStatus } from "@foxytail/features";
import { Choice } from "../../Choice";
import { Button, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import type { Run } from "./actions";

export function ArtworkRefreshSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [status, setStatus] = useState<ArtworkRefreshStatus | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const loaded = await artwork_refresh_status(api);
      if (active) setStatus(loaded);
    });
    return () => {
      active = false;
    };
  }, [api, run]);
  const work = (task: () => Promise<ArtworkRefreshStatus>) =>
    void run(async () => {
      setBusy(true);
      try {
        setStatus(await task());
      } finally {
        setBusy(false);
      }
    });
  if (!status) return null;
  const interval = status.policy.interval_days;
  const known = artworkRefreshIntervals.some(([days]) => days === interval);
  const options = [
    ...(known ? [] : [{ id: String(interval), label: `Every ${interval} days` }]),
    ...artworkRefreshIntervals.map(([days, label]) => ({ id: String(days), label })),
  ];
  const counts: [string, number][] = [
    ["From providers", status.refreshing],
    ["Due for update", status.due],
    ["Chosen by hand", status.kept],
  ];
  return (
    <View style={styles.form}>
      <Text accessibilityRole="header" style={styles.section}>
        Artwork updates
      </Text>
      <View style={{ gap: 4 }}>
        {counts.map(([label, value]) => (
          <View key={label} style={[styles.row, { justifyContent: "space-between", gap: 8 }]}>
            <Text style={styles.text}>{label}</Text>
            <Text style={styles.label}>{value}</Text>
          </View>
        ))}
      </View>
      <View style={styles.row}>
        <Choice
          label="Update provider artwork"
          value={String(interval)}
          disabled={busy}
          options={options}
          change={(days) =>
            work(() =>
              artwork_refresh_update(api, {
                interval_days: Number(days),
                revision: status.policy.revision,
              }),
            )
          }
        />
        <Button
          title="Update now"
          icon="refresh"
          disabled={busy || status.refreshing === 0}
          action={() => work(() => artwork_refresh_all(api))}
        />
      </View>
    </View>
  );
}
