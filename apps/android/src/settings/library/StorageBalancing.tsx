import { useState } from "react";
import { View } from "react-native";
import type { BalanceSettings } from "@foxytail/contracts";
import {
  balanceDraft,
  balanceInput,
  balanceStrategies,
  weekdays,
  type BalanceDraft,
} from "@foxytail/features";
import { Button, Check, Chip, Field, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { Advanced } from "../advanced";

const deviceTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

export function StorageBalancing({
  settings,
  busy,
  confirmed,
  save,
}: {
  settings: BalanceSettings;
  busy: boolean;
  confirmed: boolean;
  save: (settings: BalanceSettings) => Promise<void>;
}) {
  const styles = useStyles();
  const saved = balanceDraft(settings, deviceTimezone);
  const [draft, setDraft] = useState<BalanceDraft>(saved);
  const input = balanceInput(draft, settings.revision);
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const change = (next: Partial<BalanceDraft>) => setDraft((current) => ({ ...current, ...next }));
  const percentage = draft.strategy === "percentage";
  return (
    <View style={styles.form}>
      <Check
        label="Automatic balancing"
        value={draft.enabled}
        disabled={busy}
        change={(enabled) => change({ enabled })}
      />
      <Text style={styles.label}>Goal</Text>
      <View style={styles.row}>
        {balanceStrategies.map(([strategy, label]) => (
          <Button
            key={strategy}
            title={label}
            selected={draft.strategy === strategy}
            disabled={busy}
            action={() => change({ strategy })}
          />
        ))}
      </View>
      <Advanced>
        {percentage ? (
          <Field
            label="Allowed difference (%)"
            value={draft.tolerancePercent}
            onChangeText={(tolerancePercent) => change({ tolerancePercent })}
            keyboardType="number-pad"
            maxLength={2}
            editable={!busy}
          />
        ) : (
          <Field
            label="Allowed difference (GiB)"
            value={draft.toleranceGib}
            onChangeText={(toleranceGib) => change({ toleranceGib })}
            keyboardType="number-pad"
            maxLength={6}
            editable={!busy}
          />
        )}
        <Field
          label="Limit per run (GiB)"
          value={draft.limitGib}
          onChangeText={(limitGib) => change({ limitGib })}
          placeholder="No limit"
          keyboardType="number-pad"
          maxLength={7}
          editable={!busy}
        />
      </Advanced>
      {draft.enabled && (
        <>
          <Text style={styles.label}>Days</Text>
          <View style={[styles.row, { gap: 6 }]}>
            {weekdays.map(([day, label]) => {
              const selected = draft.days.includes(day);
              return (
                <Chip
                  key={day}
                  title={label}
                  selected={selected}
                  disabled={busy}
                  action={() =>
                    change({
                      days: selected
                        ? draft.days.filter((entry) => entry !== day)
                        : [...draft.days, day],
                    })
                  }
                />
              );
            })}
          </View>
          <Field
            label={draft.timezone === deviceTimezone ? "Start" : `Start (${draft.timezone})`}
            value={draft.start}
            onChangeText={(start) => change({ start })}
            placeholder="HH:MM"
            keyboardType="numbers-and-punctuation"
            maxLength={5}
            editable={!busy}
          />
          <Field
            label="Duration (hours)"
            value={draft.hours}
            onChangeText={(hours) => change({ hours })}
            keyboardType="decimal-pad"
            maxLength={5}
            editable={!busy}
          />
        </>
      )}
      <View style={styles.row}>
        <Button
          title="Save balancing"
          primary
          disabled={!dirty || !input || busy}
          action={() => {
            if (input) void save(input);
          }}
        />
        {dirty && <Button title="Discard changes" disabled={busy} action={() => setDraft(saved)} />}
        {confirmed && !dirty && <Text style={styles.muted}>Saved</Text>}
      </View>
    </View>
  );
}
