import { StyleSheet, View } from "react-native";
import type { StorageBalance } from "@foxytail/contracts";
import {
  activeMove,
  balanceRunTime,
  formatBytes,
  moveStatus,
  percentLabel,
  runOutcome,
  runTotals,
  shortPath,
} from "@foxytail/features";
import { useStyles } from "../../controls";
import { ProgressBar } from "../../ProgressBar";
import { Text } from "../../ThemedText";

const layout = StyleSheet.create({
  box: { minHeight: 152, justifyContent: "center" },
  idle: { gap: 4, marginVertical: 6 },
});

export function StorageStatus({ balance, running }: { balance: StorageBalance; running: boolean }) {
  const styles = useStyles();
  const move = activeMove(balance);
  const totals = balance.run ? runTotals(balance.run) : null;
  if (running)
    return (
      <View accessibilityLiveRegion="polite" style={[styles.item, layout.box, { gap: 6 }]}>
        {move ? (
          <>
            <Text numberOfLines={1} style={styles.label}>
              {move.name}
            </Text>
            <Text
              style={styles.text}
            >{`${moveStatus(move)} · ${percentLabel(move.progress)}`}</Text>
            <ProgressBar value={move.progress} />
            <Text numberOfLines={1} style={styles.muted}>
              {`${formatBytes(move.bytes)} · ${shortPath(move.source)} → ${shortPath(move.destination)}`}
            </Text>
          </>
        ) : (
          <Text style={styles.label}>Running</Text>
        )}
        {totals && <Text style={styles.muted}>{`${totals} moved`}</Text>}
      </View>
    );
  const outcome = runOutcome(balance.run);
  return (
    <View style={[layout.box, layout.idle]}>
      {outcome && balance.run?.finishedAt && (
        <Text style={styles.text}>
          <Text style={styles.label}>{outcome}</Text>
          <Text style={styles.muted}>
            {` · ${[totals, balanceRunTime(balance.run.finishedAt)].filter(Boolean).join(" · ")}`}
          </Text>
        </Text>
      )}
      {balance.nextRunAt && (
        <Text style={styles.muted}>{`Next run ${balanceRunTime(balance.nextRunAt)}`}</Text>
      )}
    </View>
  );
}
