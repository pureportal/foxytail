import { useState } from "react";
import { message } from "@foxytail/features";
import { Button, IconButton, Input, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

export function ProtectedToggle({
  unlocked,
  hide,
  unlock,
}: {
  unlocked: boolean;
  hide: () => void;
  unlock: (pin: string) => Promise<void>;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (unlocked)
    return <IconButton icon="unlock" label="Hide protected libraries" active action={hide} />;
  function close() {
    setOpen(false);
    setPin("");
    setError("");
  }
  async function submit() {
    setBusy(true);
    setError("");
    try {
      await unlock(pin);
      close();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <IconButton icon="lock" label="Unlock protected libraries" action={() => setOpen(true)} />
      {open && (
        <ThemedModal title="Unlock protected libraries" close={close}>
          <Input
            value={pin}
            onChangeText={setPin}
            secureTextEntry
            keyboardType="number-pad"
            maxLength={12}
            accessibilityLabel="PIN"
            placeholder="PIN"
            editable={!busy}
            onSubmitEditing={() => void submit()}
          />
          {error !== "" && (
            <Text accessibilityRole="alert" style={styles.error}>
              {error}
            </Text>
          )}
          <Button primary title="Unlock" busy={busy} disabled={!pin} action={() => void submit()} />
        </ThemedModal>
      )}
    </>
  );
}
