import { useEffect, useState } from "react";
import { View } from "react-native";
import { Button, Field, useStyles } from "../../controls";
import { Text } from "../../ThemedText";

export function NumberField({
  label,
  value,
  minimum,
  maximum,
  change,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  change: (value: number) => void;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const parsed = Number.parseInt(draft, 10);
    if (!Number.isFinite(parsed)) return setDraft(String(value));
    const next = Math.min(maximum, Math.max(minimum, parsed));
    setDraft(String(next));
    if (next !== value) change(next);
  };
  return (
    <View style={{ minWidth: 120 }}>
      <Field
        label={label}
        value={draft}
        onChangeText={setDraft}
        onBlur={commit}
        onSubmitEditing={commit}
        keyboardType="number-pad"
        maxLength={4}
      />
    </View>
  );
}

export function PercentStepper({
  label,
  value,
  minimum,
  maximum,
  change,
}: {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  change: (value: number) => void;
}) {
  const styles = useStyles();
  const step = (delta: number) => change(Math.min(maximum, Math.max(minimum, value + delta)));
  return (
    <View style={{ gap: 2 }}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.row}>
        <Button
          icon="arrowDown"
          label={`Decrease ${label}`}
          disabled={value <= minimum}
          action={() => step(-5)}
        />
        <Text style={[styles.text, { minWidth: 48, textAlign: "center" }]}>{value}%</Text>
        <Button
          icon="arrowUp"
          label={`Increase ${label}`}
          disabled={value >= maximum}
          action={() => step(5)}
        />
      </View>
    </View>
  );
}
