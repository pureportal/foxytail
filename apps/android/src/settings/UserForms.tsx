import { useState } from "react";
import { ScrollView, View } from "react-native";
import { create_account, update_account, type Api } from "@foxytail/sdk";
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
    birthYear: String(account?.birthYear ?? new Date().getFullYear() - 8),
    ratingOffset: account?.ratingOffset ?? 0,
  };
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
  refresh,
  close,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState("");
  const [roles, setRoles] = useState(() => initialRoles());
  const [busy, submit] = useSubmit(run, close);
  const ready = name.trim() !== "" && rolesReady(roles);
  return (
    <ThemedModal title="Create account" steady="compact" close={close}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <Field label="Name" value={name} maxLength={64} onChangeText={setName} />
        <AccountRoleFields roles={roles} change={setRoles} />
        <Button
          primary
          title="Create account"
          busy={busy}
          disabled={!ready}
          action={() =>
            submit(async () => {
              await create_account(api, {
                name: name.trim(),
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
  clearPin,
  remove,
}: {
  api: Api;
  run: Run;
  account: Account;
  own: boolean;
  refresh: () => Promise<void>;
  close: () => void;
  clearPin: () => void;
  remove: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState(account.name);
  const [roles, setRoles] = useState(() => initialRoles(account));
  const [busy, submit] = useSubmit(run, close);
  const trimmedName = name.trim();
  return (
    <ThemedModal title={account.name} steady="compact" close={close}>
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        <ProfilePhoto
          api={api}
          name={account.name}
          account={account}
          run={run}
          onChange={refresh}
        />
        <Field label="Name" value={name} maxLength={64} onChangeText={setName} />
        {!own && <AccountRoleFields roles={roles} change={setRoles} />}
        <View style={styles.row}>
          <Button
            primary
            title="Save"
            busy={busy}
            disabled={!trimmedName || (!own && !rolesReady(roles))}
            action={() =>
              submit(async () => {
                await update_account(
                  api,
                  { id: account.id },
                  {
                    name: trimmedName,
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
            <Button destructive icon="trash" title="Delete account" action={remove} />
            {account.pin && <Button icon="unlock" title="Remove PIN" action={clearPin} />}
          </View>
        )}
      </ScrollView>
    </ThemedModal>
  );
}
