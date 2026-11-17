import { View } from "react-native";
import type { BalanceMove, BalancePlan } from "@foxytail/contracts";
import { balanceMoveTime, formatBytes, moveStatus, shortPath } from "@foxytail/features";
import { useStyles } from "../../controls";
import { usePalette } from "../../palette";
import { Text } from "../../ThemedText";

function MoveRow({
  name,
  source,
  destination,
  bytes,
  status,
}: {
  name: string;
  source: string;
  destination: string;
  bytes: number;
  status?: string;
}) {
  const styles = useStyles();
  const palette = usePalette();
  return (
    <View style={{ gap: 2, paddingVertical: 6, borderTopWidth: 1, borderColor: palette.hairline }}>
      <View style={[styles.row, { justifyContent: "space-between", gap: 8 }]}>
        <Text style={[styles.text, { flexShrink: 1 }]}>{name}</Text>
        <Text style={styles.muted}>{formatBytes(bytes)}</Text>
      </View>
      <Text style={styles.muted}>{`${shortPath(source)} → ${shortPath(destination)}`}</Text>
      {status && <Text style={styles.muted}>{status}</Text>}
    </View>
  );
}

export function StorageMoves({ plan, moves }: { plan: BalancePlan | null; moves: BalanceMove[] }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 12 }}>
      <View>
        <Text accessibilityRole="header" style={styles.label}>
          Next
          {plan && plan.count > 0 && (
            <Text style={styles.muted}>
              {`  ${plan.count} ${plan.count === 1 ? "title" : "titles"} · ${formatBytes(plan.bytes)}`}
            </Text>
          )}
        </Text>
        {plan && plan.count === 0 && <Text style={styles.muted}>Nothing to move.</Text>}
        {plan?.moves.map((move) => (
          <MoveRow
            key={`${move.source}/${move.name}`}
            name={move.name}
            source={move.source}
            destination={move.destination}
            bytes={move.bytes}
          />
        ))}
      </View>
      {moves.length > 0 && (
        <View>
          <Text accessibilityRole="header" style={styles.label}>
            Recent
          </Text>
          {moves.map((move) => (
            <MoveRow
              key={move.id}
              name={move.name}
              source={move.source}
              destination={move.destination}
              bytes={move.bytes}
              status={`${moveStatus(move)} · ${balanceMoveTime(move.updated_at)}`}
            />
          ))}
        </View>
      )}
    </View>
  );
}
