import { showDialog } from "../ConfirmDialog";
import { useCallback, useEffect, useState } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import {
  allPages,
  list_accounts,
  delete_account_pin,
  delete_account,
  type Api,
} from "@foxytail/sdk";
import type { Identity, components } from "@foxytail/contracts";
import { accountSummary } from "@foxytail/features";
import { Button, listEndPadding, useStyles } from "../controls";
import { Icon } from "../Icon";
import { usePalette } from "../palette";
import { Text } from "../ThemedText";
import { ViewerAvatar } from "../ViewerAvatar";
import { CreateAccount, EditAccount } from "./UserForms";

type Account = components["schemas"]["Account"];
type Run = (work: () => Promise<void>) => Promise<void>;
type Dialog = { kind: "create" } | { kind: "edit"; id: string };

function UserRow({ account, own, open }: { account: Account; own: boolean; open: () => void }) {
  const styles = useStyles();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Edit ${account.name}`}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={open}
      style={({ pressed }) => [
        styles.item,
        { flexDirection: "row", alignItems: "center", gap: 14 },
        focused && styles.focused,
        pressed && styles.pressed,
      ]}
    >
      <ViewerAvatar name={account.name} avatar={account.avatar} size={48} />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={[styles.label, { fontWeight: "700" }]}>
          {account.name}
        </Text>
        <Text numberOfLines={1} style={styles.muted}>
          {accountSummary(account, own)}
        </Text>
      </View>
      <Icon name="edit" size={18} color={focused ? palette.text : palette.muted} />
    </Pressable>
  );
}

export function UserSettings({ api, identity, run }: { api: Api; identity: Identity; run: Run }) {
  const styles = useStyles();
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = useCallback(() => setDialog(null), []);
  const refresh = useCallback(async () => {
    setAccounts(await allPages((query) => list_accounts(api, query)));
  }, [api]);
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  const selected =
    dialog && dialog.kind !== "create"
      ? accounts?.find((account) => account.id === dialog.id)
      : undefined;
  const remove = (account: Account) =>
    showDialog("Delete account", `${account.name} will be deleted. Their requests move to you.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete account",
        style: "destructive",
        onPress: () =>
          void run(async () => {
            await delete_account(api, { id: account.id });
            close();
            await refresh();
          }),
      },
    ]);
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
        renderItem={({ item: account }) => (
          <UserRow
            account={account}
            own={account.id === identity.accountId}
            open={() => setDialog({ kind: "edit", id: account.id })}
          />
        )}
      />
      {dialog?.kind === "create" && (
        <CreateAccount api={api} run={run} refresh={refresh} close={close} />
      )}
      {dialog?.kind === "edit" && selected && (
        <EditAccount
          key={selected.id}
          api={api}
          run={run}
          account={selected}
          own={selected.id === identity.accountId}
          refresh={refresh}
          close={close}
          clearPin={() =>
            void run(async () => {
              await delete_account_pin(api, { id: selected.id });
              await refresh();
            })
          }
          remove={() => remove(selected)}
        />
      )}
    </>
  );
}
