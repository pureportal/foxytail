import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { get_metadata_policy, update_metadata_policy, type Api } from "@foxytail/sdk";
import type { Library } from "@foxytail/contracts";
import {
  chooseMetadataSource,
  metadataPolicyFields,
  metadataSourceAt,
  metadataPolicySourceLabels,
  metadataSourceRanks,
  type MetadataPolicy as Policy,
  type MetadataSource,
} from "@foxytail/features";
import { Choice } from "../../Choice";
import { Button, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { Dialog } from "./Dialog";

const sourceOptions = Object.entries(metadataPolicySourceLabels).map(([id, label]) => ({
  id: id as MetadataSource,
  label,
}));
const fieldOptions = Object.entries(metadataPolicyFields).map(([id, label]) => ({ id, label }));

function SourceOrder({
  order,
  disabled,
  change,
}: {
  order: MetadataSource[];
  disabled: boolean;
  change: (order: MetadataSource[]) => void;
}) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      {metadataSourceRanks.map((label, rank) => (
        <Choice
          key={label}
          label={label}
          value={metadataSourceAt(order, rank)}
          disabled={disabled}
          options={sourceOptions}
          change={(source) => change(chooseMetadataSource(order, rank, source))}
        />
      ))}
    </View>
  );
}

export function MetadataPolicy({
  api,
  library,
  close,
}: {
  api: Api;
  library: Library;
  close: () => void;
}) {
  const styles = useStyles();
  const original = useRef("");
  const [policy, setPolicy] = useState<Policy | null>(null);
  const [field, setField] = useState("title");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    get_metadata_policy(api, { id: library.id }).then(
      (loaded) => {
        if (!active) return;
        original.current = JSON.stringify(loaded);
        setPolicy(loaded);
      },
      () => active && setError("Could not load metadata sources. Close and reopen this window."),
    );
    return () => {
      active = false;
    };
  }, [api, library.id]);
  const save = () => {
    if (!policy || busy) return;
    setBusy(true);
    setError("");
    update_metadata_policy(api, { id: library.id }, policy)
      .then(close, () => setError("Could not save metadata sources. Try again."))
      .finally(() => setBusy(false));
  };
  return (
    <Dialog
      title="Metadata sources"
      close={close}
      busy={busy}
      dirty={policy !== null && original.current !== JSON.stringify(policy)}
      error={error}
    >
      <Text style={styles.muted}>{library.name}</Text>
      {policy && (
        <>
          <Text accessibilityRole="header" style={styles.label}>
            Default
          </Text>
          <SourceOrder
            order={policy.order}
            disabled={busy}
            change={(order) => setPolicy({ ...policy, order })}
          />
          <Text accessibilityRole="header" style={styles.label}>
            Fields
          </Text>
          <View style={styles.row}>
            <Choice
              label="Field"
              value={field}
              disabled={busy}
              options={fieldOptions}
              change={setField}
            />
            <Button
              title="Add field"
              disabled={busy || Boolean(policy.fields[field])}
              action={() =>
                setPolicy({ ...policy, fields: { ...policy.fields, [field]: [...policy.order] } })
              }
            />
          </View>
          {Object.entries(policy.fields).map(([name, order]) => (
            <View key={name} style={styles.item}>
              <Text accessibilityRole="header" style={styles.label}>
                {metadataPolicyFields[name] ?? name}
              </Text>
              <SourceOrder
                order={order}
                disabled={busy}
                change={(next) =>
                  setPolicy({ ...policy, fields: { ...policy.fields, [name]: next } })
                }
              />
              <View style={styles.row}>
                <Button
                  destructive
                  title="Remove field"
                  label={`Remove ${metadataPolicyFields[name] ?? name}`}
                  disabled={busy}
                  action={() => {
                    const fields = { ...policy.fields };
                    delete fields[name];
                    setPolicy({ ...policy, fields });
                  }}
                />
              </View>
            </View>
          ))}
          <Button
            title={busy ? "Saving…" : "Save metadata sources"}
            primary
            busy={busy}
            action={save}
          />
        </>
      )}
    </Dialog>
  );
}
