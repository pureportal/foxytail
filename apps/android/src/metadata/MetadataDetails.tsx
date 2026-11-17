import { View } from "react-native";
import { metadataOverridden, metadataSourceLabel } from "@foxytail/features";
import { Button, Input, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { FieldControl, FieldFrame, type FieldFrameProps } from "./MetadataField";
import type { MetadataRecordState } from "./useMetadataRecord";

export function MetadataDetails({ state }: { state: MetadataRecordState }) {
  const styles = useStyles();
  const { record, draft, busy } = state;
  if (!record || !draft) return null;
  const frame = (field: string, label: string): FieldFrameProps => ({
    label,
    locked: state.locks.includes(field),
    source: metadataSourceLabel(record.provenance[field]),
    canReset: metadataOverridden(record.provenance[field]),
    disabled: busy,
    onLock: (locked) => state.lock(field, locked),
    onReset: () => state.reset(field),
  });
  const titleMissing = !draft.title.trim();
  return (
    <View style={styles.form}>
      <FieldFrame {...frame("title", "Title")}>
        <Input
          accessibilityLabel="Title"
          style={{ marginVertical: 0 }}
          value={draft.title}
          maxLength={300}
          editable={!busy}
          onChangeText={(title) => state.update({ ...draft, title })}
        />
        {titleMissing && (
          <Text accessibilityRole="alert" style={styles.error}>
            Enter a title.
          </Text>
        )}
      </FieldFrame>
      {state.fields.map((field) => (
        <FieldControl
          key={field.key}
          field={field}
          value={draft.values[field.key] ?? ""}
          disabled={busy}
          frame={frame(field.key, field.label)}
          onChange={(value) =>
            state.update({ ...draft, values: { ...draft.values, [field.key]: value } })
          }
        />
      ))}
      <View style={[styles.row, { justifyContent: "flex-end" }]}>
        {state.saved && !state.changed && (
          <Text accessibilityLiveRegion="polite" style={styles.muted}>
            Metadata saved.
          </Text>
        )}
        {state.changed && <Button title="Revert" disabled={busy} action={state.revert} />}
        <Button
          primary
          title={busy ? "Saving…" : "Save metadata"}
          disabled={busy || titleMissing}
          action={state.save}
        />
      </View>
    </View>
  );
}
