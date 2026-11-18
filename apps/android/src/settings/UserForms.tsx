import { useState } from "react";
import { ScrollView, View } from "react-native";
import {
  auth_create_account,
  auth_reset_account_password,
  auth_update_account,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { accountRole, accountRoles } from "@foxytail/features";
import { Button, Field, useStyles } from "../controls";
import { ProfilePhoto } from "../ProfilePhoto";
import { ThemedModal } from "../ThemedModal";
import { AccountRoleFields, validBirthYear, type AccountRoles } from "./AccountRoleFields";

type Account = components["schemas"]["Account"];
type Run = (work: () => Promise<void>) => Promise<void>;

function rolesInput(roles: AccountRoles) {
  return accountRoles({
    role: roles.role,
    birthYear: Number(roles.birthYear),
    ratingOffset: roles.ratingOffset,
  });
}

function rolesReady(roles: AccountRoles) {
  return roles.role !== "child" || validBirthYear(roles.birthYear);
}

function initialRoles(account?: Account): AccountRoles {
  return {
    role: account ? accountRole(account) : "standard",
    birthYear: String(account?.birth_year ?? new Date().getFullYear() - 8),
    ratingOffset: account?.rating_offset ?? 0,
  };
}

function UsernameField({ value, change }: { value: string; change: (value: string) => void }) {
  return (
    <Field
      label="Username"
      value={value}
      maxLength={64}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="off"
      onChangeText={change}
    />
  );
}

function PasswordField({
  value,
  change,
  minLength,
}: {
  value: string;
  change: (value: string) => void;
  minLength: number;
}) {
  return (
    <Field
      label="Password"
      value={value}
      onChangeText={change}
      secureTextEntry
      maxLength={1024}
      autoCapitalize="none"
      autoCorrect={false}
      autoComplete="password-new"
      placeholder={`${minLength}+ characters`}
    />
  );
}

function useSubmit(run: Run, close: () => void) {
  const [busy, setBusy] = useState(false);
  const submit = (work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    void run(async () => {
      try {
        await work();
        close();
      } finally {
        setBusy(false);
      }
    });
  };
  return [busy, submit] as const;
}

export function CreateAccount({
  api,
  run,
  passwordMinLength,
  refresh,
  close,
}: {
  api: Api;
  run: Run;
  passwordMinLength: number;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [roles, setRoles] = useState(() => initialRoles());
  const [busy, submit] = useSubmit(run, close);
  const ready = username.trim() !== "" && password.length >= passwordMinLength && rolesReady(roles);
  return (
    <ThemedModal title="Create account" close={close}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Field label="Name" value={name} maxLength={64} onChangeText={setName} />
        <UsernameField value={username} change={setUsername} />
        <PasswordField value={password} change={setPassword} minLength={passwordMinLength} />
        <AccountRoleFields roles={roles} change={setRoles} />
        <Button
          primary
          title="Create account"
          busy={busy}
          disabled={!ready}
          action={() =>
            submit(async () => {
              await auth_create_account(api, {
                name: name.trim(),
                username: username.trim(),
                password,
                ...rolesInput(roles),
              });
              await refresh();
            })
          }
        />
      </ScrollView>
    </ThemedModal>
  );
}

export function EditAccount({
  api,
  run,
  account,
  own,
  refresh,
  close,
  resetPassword,
  clearPin,
  remove,
}: {
  api: Api;
  run: Run;
  account: Account;
  own: boolean;
  refresh: () => Promise<void>;
  close: () => void;
  resetPassword?: () => void;
  clearPin: () => void;
  remove: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState(account.name);
  const [username, setUsername] = useState(account.username);
  const [roles, setRoles] = useState(() => initialRoles(account));
  const [busy, submit] = useSubmit(run, close);
  const trimmedName = name.trim();
  const trimmedUsername = username.trim();
  return (
    <ThemedModal title={account.name} close={close}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <ProfilePhoto
          api={api}
          name={account.name}
          account={account}
          run={run}
          onChange={refresh}
        />
        <Field label="Name" value={name} maxLength={64} onChangeText={setName} />
        <UsernameField value={username} change={setUsername} />
        {!own && <AccountRoleFields roles={roles} change={setRoles} />}
        <View style={styles.row}>
          <Button
            primary
            title="Save"
            busy={busy}
            disabled={!trimmedName || !trimmedUsername || (!own && !rolesReady(roles))}
            action={() =>
              submit(async () => {
                await auth_update_account(
                  api,
                  { id: account.id },
                  {
                    name: trimmedName,
                    username: trimmedUsername,
                    ...(own ? {} : rolesInput(roles)),
                  },
                );
                await refresh();
              })
            }
          />
        </View>
        {!own && (
          <View style={[styles.row, { marginTop: 8 }]}>
            <Button
              icon="lock"
              title="Reset password"
              disabled={!resetPassword}
              action={() => resetPassword?.()}
            />
            {account.pin && <Button icon="unlock" title="Remove PIN" action={clearPin} />}
            <Button destructive icon="trash" title="Delete account" action={remove} />
          </View>
        )}
      </ScrollView>
    </ThemedModal>
  );
}

export function ResetPassword({
  api,
  run,
  account,
  passwordMinLength,
  close,
}: {
  api: Api;
  run: Run;
  account: Account;
  passwordMinLength: number;
  close: () => void;
}) {
  const styles = useStyles();
  const [password, setPassword] = useState("");
  const [busy, submit] = useSubmit(run, close);
  return (
    <ThemedModal title={`Reset password for ${account.name}`} close={close}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <PasswordField value={password} change={setPassword} minLength={passwordMinLength} />
        <Button
          primary
          title="Reset password"
          busy={busy}
          disabled={password.length < passwordMinLength}
          action={() =>
            submit(() => auth_reset_account_password(api, { id: account.id }, { password }))
          }
        />
      </ScrollView>
    </ThemedModal>
  );
}
