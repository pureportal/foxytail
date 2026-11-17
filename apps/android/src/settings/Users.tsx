import { useCallback, useEffect, useState } from "react";
import { Alert, FlatList, Platform, View } from "react-native";
import {
  auth_accounts,
  auth_clear_account_pin,
  auth_delete_account,
  setup_status,
  type Api,
} from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { accountSummary } from "@foxytail/features";
import { ActionRow, Button, listEndPadding, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { CreateAccount, EditAccount, ResetPassword } from "./UserForms";

type Account = components["schemas"]["Account"];
type Run = (work: () => Promise<void>) => Promise<void>;
type Dialog =
  | { kind: "create" }
  | { kind: "edit"; account: Account }
  | { kind: "password"; account: Account };

export function UserSettings({ api, identity, run }: { api: Api; identity: Identity; run: Run }) {
  const styles = useStyles();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [passwordMinLength, setPasswordMinLength] = useState<number | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = useCallback(() => setDialog(null), []);
  const refresh = useCallback(async () => {
    const [setup, accounts] = await Promise.all([setup_status(api), auth_accounts(api)]);
    setPasswordMinLength(setup.password_min_length);
    setAccounts(accounts);
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  const remove = (account: Account) =>
    Alert.alert(
      "Delete account",
      `${account.name} will be deleted. Their requests move to you.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Delete account",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              await auth_delete_account(api, { id: account.id });
              await refresh();
            }),
        },
      ],
      { cancelable: true },
    );
  return (
    <>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        data={accounts ?? []}
        keyExtractor={(account) => account.id}
        contentContainerStyle={{ paddingBottom: listEndPadding }}
        ListHeaderComponent={
          <View style={styles.row}>
            <Button
              primary
              icon="plus"
              title="Create account"
              disabled={passwordMinLength === null}
              action={() => setDialog({ kind: "create" })}
            />
          </View>
        }
        ListEmptyComponent={
          accounts === null ? (
            <Text accessibilityRole="progressbar" style={styles.text}>
              Loading…
            </Text>
          ) : undefined
        }
        renderItem={({ item: account }) => {
          const own = account.id === identity.account_id;
          const summary = accountSummary(account, own);
          return (
            <View style={styles.item}>
              <Text style={[styles.label, { fontWeight: "700" }]}>{account.name}</Text>
              {summary !== "" && <Text style={styles.muted}>{summary}</Text>}
              <ActionRow>
                <Button
                  icon="edit"
                  title="Edit"
                  label={`Edit ${account.name}`}
                  action={() => setDialog({ kind: "edit", account })}
                />
                {!own && (
                  <Button
                    icon="lock"
                    title="Reset password"
                    label={`Reset password for ${account.name}`}
                    disabled={passwordMinLength === null}
                    action={() => setDialog({ kind: "password", account })}
                  />
                )}
                {!own && account.pin && (
                  <Button
                    icon="unlock"
                    title="Remove PIN"
                    label={`Remove PIN for ${account.name}`}
                    action={() =>
                      void run(async () => {
                        await auth_clear_account_pin(api, { id: account.id });
                        await refresh();
                      })
                    }
                  />
                )}
                {!own && (
                  <Button
                    destructive
                    icon="trash"
                    title="Delete"
                    label={`Delete ${account.name}`}
                    action={() => remove(account)}
                  />
                )}
              </ActionRow>
            </View>
          );
        }}
      />
      {dialog?.kind === "create" && passwordMinLength !== null && (
        <CreateAccount
          api={api}
          run={run}
          passwordMinLength={passwordMinLength}
          refresh={refresh}
          close={close}
        />
      )}
      {dialog?.kind === "edit" && (
        <EditAccount
          api={api}
          run={run}
          account={dialog.account}
          own={dialog.account.id === identity.account_id}
          refresh={refresh}
          close={close}
        />
      )}
      {dialog?.kind === "password" && passwordMinLength !== null && (
        <ResetPassword
          api={api}
          run={run}
          account={dialog.account}
          passwordMinLength={passwordMinLength}
          close={close}
        />
      )}
    </>
  );
}
