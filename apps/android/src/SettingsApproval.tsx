import { useState } from "react";
import { ScrollView, View } from "react-native";
import type { Identity } from "@foxytail/contracts";
import { Button, Field, useStyles } from "./controls";

export function SettingsApproval({
  identity,
  approve,
  run,
}: {
  identity: Identity;
  approve: (secret: { pin: string } | { password: string }) => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [usePin, setUsePin] = useState(identity.pin);
  const [secret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const valid = usePin ? /^\d{4,12}$/.test(secret) : secret.length > 0;
  const submit = () =>
    void run(async () => {
      if (busy || !valid) return;
      setBusy(true);
      try {
        await approve(usePin ? { pin: secret } : { password: secret });
      } finally {
        setSecret("");
        setBusy(false);
      }
    });
  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Field
        key={usePin ? "pin" : "password"}
        label={usePin ? "PIN" : "Password"}
        value={secret}
        onChangeText={setSecret}
        secureTextEntry
        keyboardType={usePin ? "number-pad" : "default"}
        maxLength={usePin ? 12 : 1024}
        autoComplete={usePin ? "off" : "current-password"}
        editable={!busy}
        onSubmitEditing={submit}
      />
      <View style={styles.row}>
        <Button title="Continue" primary busy={busy} disabled={!valid} action={submit} />
        {identity.pin && (
          <Button
            title={usePin ? "Use password instead" : "Use PIN instead"}
            disabled={busy}
            action={() => {
              setUsePin(!usePin);
              setSecret("");
            }}
          />
        )}
      </View>
    </ScrollView>
  );
}
