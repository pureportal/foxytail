import { useState } from "react";
import { View } from "react-native";
import {
  mimoriiGroupSelected,
  mimoriiMetricGroups,
  toggleMimoriiGroup,
  toggleMimoriiMetric,
  type MimoriiMetric,
  type MimoriiPolicy,
} from "@foxytail/features";
import { Button, Check, useStyles } from "../controls";
import { Text } from "../ThemedText";

export function MimoriiMetrics({
  policy,
  available,
  disabled,
  change,
}: {
  policy: MimoriiPolicy;
  available: MimoriiMetric[];
  disabled: boolean;
  change: (policy: MimoriiPolicy) => void;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState<string | null>(null);
  return (
    <View style={styles.form}>
      <Check
        label="Send reports"
        value={policy.enabled}
        disabled={disabled}
        change={(enabled) => change({ ...policy, enabled })}
      />
      <Check
        label="Alert on problems in selected metrics"
        value={policy.reportProblems}
        disabled={disabled}
        change={(report_problems) => change({ ...policy, reportProblems: report_problems })}
      />
      <Text style={styles.muted}>
        Only selected metrics are sent. Sending reports also reveals when this server is online.
      </Text>
      {mimoriiMetricGroups(available).map(({ group, metrics }) => {
        const expanded = open === group;
        const all = mimoriiGroupSelected(policy, metrics);
        return (
          <View key={group} style={{ gap: 4 }}>
            <View style={styles.row}>
              <Button
                title={group}
                icon="chevronRight"
                selected={expanded}
                action={() => setOpen(expanded ? null : group)}
              />
            </View>
            {expanded && (
              <View style={{ gap: 4, paddingLeft: 12 }}>
                <View style={styles.row}>
                  <Button
                    title={`${all ? "Clear" : "Select all"} ${group.toLowerCase()}`}
                    disabled={disabled}
                    action={() => change(toggleMimoriiGroup(policy, metrics))}
                  />
                </View>
                {metrics.map((metric) => (
                  <Check
                    key={metric.key}
                    label={metric.label}
                    value={policy.metrics.includes(metric.key)}
                    disabled={disabled}
                    change={(selected) => change(toggleMimoriiMetric(policy, metric.key, selected))}
                  />
                ))}
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
