import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Alert, FlatList, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import {
  PairingAdministration,
  pairingPolicyChanged,
  pairingEventLabels,
  type PairingPolicyDraft,
} from "@foxytail/features";
import { Button, Check, useStyles } from "./controls";

export function PairingAdministrationPanel({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const model = useMemo(() => new PairingAdministration(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [draft, setDraft] = useState<PairingPolicyDraft | null>(null);
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [model, run]);
  useEffect(() => {
    setDraft(
      state.policy
        ? {
            enabled: state.policy.enabled,
            approvers:
              state.policy.approvers.mode === "all"
                ? { mode: "all" }
                : {
                    mode: "selected",
                    account_ids: [...state.policy.approvers.account_ids],
                  },
          }
        : null,
    );
  }, [state.policy]);
  const busy = state.loading || state.saving;
  const selected = draft?.approvers.mode === "selected" ? draft.approvers.account_ids : [];
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      data={state.historyVisible ? state.history : []}
      keyExtractor={(entry) => entry.id}
      ListHeaderComponent={
        <View style={styles.form}>
          {state.loading && (
            <Text accessibilityRole="progressbar" style={styles.text}>
              Loading pairing settings…
            </Text>
          )}
          {draft && state.policy && (
            <>
              <Check
                label="Allow new devices"
                value={draft.enabled}
                disabled={busy}
                change={(enabled) => setDraft({ ...draft, enabled })}
              />
              <Text style={styles.text}>Approving accounts</Text>
              <View style={styles.row}>
                <Button
                  title="All accounts"
                  selected={draft.approvers.mode === "all"}
                  disabled={busy}
                  action={() => setDraft({ ...draft, approvers: { mode: "all" } })}
                />
                <Button
                  title="Selected accounts"
                  selected={draft.approvers.mode === "selected"}
                  disabled={busy}
                  action={() =>
                    setDraft({ ...draft, approvers: { mode: "selected", account_ids: [] } })
                  }
                />
              </View>
              {draft.approvers.mode === "selected" &&
                state.accounts.map((account) => (
                  <Check
                    key={account.id}
                    label={account.username}
                    value={selected.includes(account.id)}
                    disabled={busy || (!selected.includes(account.id) && selected.length >= 256)}
                    change={(checked) =>
                      setDraft({
                        ...draft,
                        approvers: {
                          mode: "selected",
                          account_ids: checked
                            ? [...selected, account.id]
                            : selected.filter((id) => id !== account.id),
                        },
                      })
                    }
                  />
                ))}
              {selected.length >= 256 && (
                <Text style={styles.text}>Choose up to 256 accounts.</Text>
              )}
              <Button
                title={state.saving ? "Saving pairing settings…" : "Save pairing settings"}
                disabled={
                  busy ||
                  (draft.approvers.mode === "selected" && !selected.length) ||
                  !pairingPolicyChanged(state.policy, draft)
                }
                action={() =>
                  void run(async () => {
                    await model.save(
                      draft,
                      (consequence) =>
                        new Promise<boolean>((resolve) => {
                          Alert.alert(
                            "Device pairing",
                            consequence,
                            [
                              { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
                              {
                                text: "Save settings",
                                style: "destructive",
                                onPress: () => resolve(true),
                              },
                            ],
                            { cancelable: true, onDismiss: () => resolve(false) },
                          );
                        }),
                    );
                  })
                }
              />
            </>
          )}
          <Button
            title="Refresh pairing settings"
            disabled={busy}
            action={() => void run(() => model.refresh())}
          />
          <Button
            title={state.historyVisible ? "Hide pairing history" : "Pairing history"}
            disabled={busy || state.historyLoading}
            action={() => void run(() => model.showHistory(!state.historyVisible))}
          />
          {state.historyVisible && (
            <Button
              title="Refresh pairing history"
              disabled={busy || state.historyLoading}
              action={() => void run(() => model.loadHistory(false))}
            />
          )}
        </View>
      }
      renderItem={({ item }) => (
        <View style={styles.item}>
          <Text style={styles.text}>{item.device_name}</Text>
          <Text style={styles.text}>{pairingEventLabels[item.event]}</Text>
          {item.administration && <Text style={styles.text}>Administration</Text>}
          {item.account_name && <Text style={styles.text}>{item.account_name}</Text>}
          {item.profile_name && <Text style={styles.text}>{item.profile_name}</Text>}
          {item.actor_name && item.actor_name !== item.account_name && (
            <Text style={styles.text}>By {item.actor_name}</Text>
          )}
          <Text style={styles.text}>{new Date(item.occurred_at).toLocaleString()}</Text>
        </View>
      )}
      ListFooterComponent={
        <View>
          {state.historyVisible && !state.historyLoading && !state.history.length && (
            <Text style={styles.text}>No pairing activity.</Text>
          )}
          {state.historyLoading && (
            <Text accessibilityRole="progressbar" style={styles.text}>
              Loading pairing history…
            </Text>
          )}
          {state.historyVisible && state.nextCursor !== null && (
            <Button
              title="More pairing activity"
              disabled={busy || state.historyLoading}
              action={() => void run(() => model.loadHistory(true))}
            />
          )}
        </View>
      }
    />
  );
}
