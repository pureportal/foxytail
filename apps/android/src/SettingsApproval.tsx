import { useState } from "react";
import { ScrollView, View } from "react-native";
import type { Identity } from "@foxytail/contracts";
import { Text } from "./ThemedText";
import { Button, Field, useStyles } from "./controls";

export function SettingsApproval({
  identity,
  approve,
  run,
}: {
  identity: Identity;
  approve: (secret: { pin: string }) => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = /^\d{4,12}$/.test(pin);
  const submit = () =>
    void run(async () => {
      if (busy || !valid) return;
      setBusy(true);
      try {
        await approve({ pin });
      } finally {
        setPin("");
        setBusy(false);
      }
    });
  if (!identity.pin)
    return (
      <ScrollView contentContainerStyle={styles.form}>
        <Text style={styles.text}>
          Set a PIN in your account settings in a browser to change settings here.
        </Text>
      </ScrollView>
    );
  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Field
        label="PIN"
        value={pin}
        onChangeText={setPin}
        secureTextEntry
        keyboardType="number-pad"
        maxLength={12}
        autoComplete="off"
        editable={!busy}
        onSubmitEditing={submit}
      />
      <View style={styles.row}>
        <Button title="Continue" primary busy={busy} disabled={!valid} action={submit} />
      </View>
    </ScrollView>
  );
}
