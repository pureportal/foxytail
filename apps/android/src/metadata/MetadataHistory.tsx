import { useState } from "react";
import { Platform, View } from "react-native";
import { metadataSources } from "@foxytail/features";
import { Button, useStyles } from "../controls";
import { Text } from "../ThemedText";
import type { MetadataRecordState } from "./useMetadataRecord";

function SourceRow({ label, source }: { label: string; source: string }) {
  const styles = useStyles();
  const [focused, setFocused] = useState(false);
  return (
    <View
      focusable={Platform.isTV}
      accessible
      accessibilityLabel={`${label}: ${source}`}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={[
        styles.row,
        { justifyContent: "space-between", gap: 12, paddingVertical: 6, paddingHorizontal: 8 },
        focused && styles.focused,
      ]}
    >
      <Text style={styles.text}>{label}</Text>
      <Text style={styles.muted}>{source}</Text>
    </View>
  );
}

export function MetadataHistory({
  state,
  restored,
}: {
  state: MetadataRecordState;
  restored: () => void;
}) {
  const styles = useStyles();
  if (!state.record) return null;
  const sources = metadataSources(state.record.provenance, state.fields);
  return (
    <View style={styles.form}>
      {sources.length > 0 && (
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={styles.section}>
            Sources
          </Text>
          {sources.map((field) => (
            <SourceRow key={field.key} label={field.label} source={field.source} />
          ))}
        </View>
      )}
      {state.history.length > 0 && (
        <View style={{ gap: 4 }}>
          <Text accessibilityRole="header" style={styles.section}>
            Changes
          </Text>
          {state.history.map((entry) => (
            <View
              key={entry.id}
              style={[styles.item, styles.row, { justifyContent: "space-between", gap: 8 }]}
            >
              <View style={{ flexShrink: 1, gap: 2 }}>
                <Text style={styles.text}>{entry.previous.title}</Text>
                <Text style={styles.muted}>{new Date(entry.changed_at).toLocaleString()}</Text>
              </View>
              <Button
                title="Restore"
                label={`Restore ${entry.previous.title}`}
                disabled={state.busy}
                action={() => state.restore(entry.id, restored)}
              />
            </View>
          ))}
        </View>
      )}
    </View>
  );
}
