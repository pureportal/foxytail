import { useEffect, useRef, useState } from "react";
import { ScrollView } from "react-native";
import { Button, Field, useStyles } from "./controls";

export function PinSettings({
  run,
  save,
  hasPin,
}: {
  run: (work: () => Promise<void>) => Promise<void>;
  save: (pin: string, password: string) => Promise<void>;
  hasPin: boolean;
}) {
  const styles = useStyles();
  const generation = useRef(0);
  const inFlight = useRef(false);
  const [pin, setPin] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Field
        label="New PIN"
        value={pin}
        onChangeText={setPin}
        secureTextEntry
        keyboardType="number-pad"
        maxLength={12}
        editable={!busy}
        autoComplete="off"
      />
      <Field
        label="Account password"
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        maxLength={1024}
        editable={!busy}
        autoComplete="current-password"
      />
      <Button
        title={busy ? "Saving PIN…" : hasPin ? "Change PIN" : "Set PIN"}
        disabled={busy || !/^\d{4,12}$/.test(pin) || !password}
        action={() => {
          if (inFlight.current) return;
          inFlight.current = true;
          setBusy(true);
          const current = generation.current;
          void run(async () => {
            try {
              await save(pin, password);
              if (current !== generation.current) return;
              setPin("");
              setPassword("");
            } finally {
              if (current === generation.current) {
                inFlight.current = false;
                setBusy(false);
              }
            }
          });
        }}
      />
    </ScrollView>
  );
}
