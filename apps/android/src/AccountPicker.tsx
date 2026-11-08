import { Text } from "./ThemedText";
import { useState } from "react";
import { Platform, ScrollView, View } from "react-native";
import { Button, Field, useStyles } from "./controls";

export type StoredAccount = { session_id: string; name: string };

export function storedAccounts(value: string): StoredAccount[] {
  const parsed: unknown = JSON.parse(value);
  if (
    !Array.isArray(parsed) ||
    !parsed.every(
      (account: unknown) =>
        typeof account === "object" &&
        account !== null &&
        "session_id" in account &&
        "name" in account &&
        typeof account.session_id === "string" &&
        typeof account.name === "string",
    )
  )
    throw new Error("Saved accounts could not be read.");
  return parsed;
}

export function AccountPicker({
  accounts,
  busy,
  open,
  add,
  signInOnce,
  switchServer,
  run,
}: {
  accounts: StoredAccount[];
  busy: boolean;
  open: (account: StoredAccount, pin?: string) => Promise<boolean>;
  add: () => void;
  signInOnce: () => void;
  switchServer: () => void;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [locked, setLocked] = useState<StoredAccount | null>(null);
  const [pin, setPin] = useState("");
  const [opening, setOpening] = useState(false);
  const disabled = busy || opening;
  const submit = (account: StoredAccount, secret?: string) =>
    void run(async () => {
      setOpening(true);
      try {
        if (!(await open(account, secret))) setLocked(account);
      } finally {
        setPin("");
        setOpening(false);
      }
    });
  if (locked)
    return (
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Text accessibilityRole="header" style={styles.heading}>
          {locked.name}
        </Text>
        <Field
          label="PIN"
          value={pin}
          onChangeText={setPin}
          secureTextEntry
          keyboardType="number-pad"
          maxLength={12}
          autoComplete="off"
          autoFocus
          editable={!disabled}
          onSubmitEditing={() => {
            if (/^\d{4,12}$/.test(pin)) submit(locked, pin);
          }}
        />
        <View style={styles.row}>
          <Button
            title="Continue"
            primary
            busy={opening}
            disabled={disabled || !/^\d{4,12}$/.test(pin)}
            action={() => submit(locked, pin)}
          />
          <Button
            title="Back"
            disabled={disabled}
            action={() => {
              setLocked(null);
              setPin("");
            }}
          />
        </View>
      </ScrollView>
    );
  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Text accessibilityRole="header" style={styles.heading}>
        Accounts
      </Text>
      {accounts.length > 0 && (
        <View style={styles.row}>
          {accounts.map((account) => (
            <Button
              key={account.session_id}
              title={account.name}
              disabled={disabled}
              action={() => submit(account)}
            />
          ))}
        </View>
      )}
      <View style={styles.row}>
        <Button title="Add account" disabled={disabled} action={add} />
        {Platform.isTV && <Button title="Sign in once" disabled={disabled} action={signInOnce} />}
        <Button title="Switch server" disabled={disabled} action={switchServer} />
      </View>
    </ScrollView>
  );
}
