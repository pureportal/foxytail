import { View } from "react-native";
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

export function StorageStatus({ balance, running }: { balance: StorageBalance; running: boolean }) {
  const styles = useStyles();
  const move = activeMove(balance);
  const totals = balance.run ? runTotals(balance.run) : null;
  if (running)
    return (
      <View accessibilityLiveRegion="polite" style={[styles.item, { gap: 6 }]}>
        {move ? (
          <>
            <Text style={styles.label}>{move.name}</Text>
            <Text
              style={styles.text}
            >{`${moveStatus(move)} · ${percentLabel(move.progress)}`}</Text>
            <ProgressBar value={move.progress} />
            <Text style={styles.muted}>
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
  if (!outcome && !balance.next_run_at) return null;
  return (
    <View style={{ gap: 4 }}>
      {outcome && balance.run?.finished_at && (
        <Text style={styles.text}>
          <Text style={styles.label}>{outcome}</Text>
          <Text style={styles.muted}>
            {` · ${[totals, balanceRunTime(balance.run.finished_at)].filter(Boolean).join(" · ")}`}
          </Text>
        </Text>
      )}
      {balance.next_run_at && (
        <Text style={styles.muted}>{`Next run ${balanceRunTime(balance.next_run_at)}`}</Text>
      )}
    </View>
  );
}
