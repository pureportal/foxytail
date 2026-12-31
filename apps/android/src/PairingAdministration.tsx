import { showDialog } from "./ConfirmDialog";
import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import {
  PairingAdministration,
  pairingPolicyChanged,
  pairingEventLabels,
  type PairingPolicyDraft,
} from "@foxytail/features";
import { Button, Check, Loading, useStyles } from "./controls";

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
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    void run(() => model.refresh()).finally(() => setSettled(true));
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
                    accountIds: [...state.policy.approvers.accountIds],
                  },
          }
        : null,
    );
  }, [state.policy]);
  const busy = state.loading || state.saving;
  const selected = draft?.approvers.mode === "selected" ? draft.approvers.accountIds : [];
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      data={state.historyVisible ? state.history : []}
      keyExtractor={(entry) => entry.id}
      ListHeaderComponent={
        <View style={styles.form}>
          {!settled && <Loading label="Loading pairing settings" />}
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
                    setDraft({ ...draft, approvers: { mode: "selected", accountIds: [] } })
                  }
                />
              </View>
              {draft.approvers.mode === "selected" &&
                state.accounts.map((account) => (
                  <Check
                    key={account.id}
                    label={account.name}
                    value={selected.includes(account.id)}
                    disabled={busy || (!selected.includes(account.id) && selected.length >= 256)}
                    change={(checked) =>
                      setDraft({
                        ...draft,
                        approvers: {
                          mode: "selected",
                          accountIds: checked
                            ? [...selected, account.id]
                            : selected.filter((id) => id !== account.id),
                        },
                      })
                    }
                  />
                ))}
              <Button
                title="Save pairing settings"
                busy={state.saving}
                disabled={
                  state.loading ||
                  (draft.approvers.mode === "selected" && !selected.length) ||
                  !pairingPolicyChanged(state.policy, draft)
                }
                action={() =>
                  void run(async () => {
                    await model.save(
                      draft,
                      (consequence) =>
                        new Promise<boolean>((resolve) => {
                          showDialog("Device pairing", consequence, [
                            { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
                            {
                              text: "Save settings",
                              style: "destructive",
                              onPress: () => resolve(true),
                            },
                          ]);
                        }),
                    );
                  })
                }
              />
            </>
          )}
          {settled && (
            <Button
              title="Refresh pairing settings"
              busy={state.loading}
              disabled={state.saving}
              action={() => void run(() => model.refresh())}
            />
          )}
          {settled && (
            <Button
              title={state.historyVisible ? "Hide pairing history" : "Pairing history"}
              disabled={busy || state.historyLoading}
              action={() => void run(() => model.showHistory(!state.historyVisible))}
            />
          )}
          {selected.length >= 256 && <Text style={styles.text}>Choose up to 256 accounts.</Text>}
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
          <Text style={styles.text}>{item.deviceName}</Text>
          <Text style={styles.text}>{pairingEventLabels[item.event]}</Text>
          {item.accountName && <Text style={styles.text}>{item.accountName}</Text>}
          {item.profileName && <Text style={styles.text}>{item.profileName}</Text>}
          {item.actorName && item.actorName !== item.accountName && (
            <Text style={styles.text}>By {item.actorName}</Text>
          )}
          <Text style={styles.text}>{new Date(item.occurredAt).toLocaleString()}</Text>
        </View>
      )}
      ListFooterComponent={
        <View>
          {state.historyVisible && !state.historyLoading && !state.history.length && (
            <Text style={styles.text}>No pairing activity.</Text>
          )}
          {state.historyVisible && state.nextCursor !== null && (
            <Button
              title="More pairing activity"
              disabled={busy || state.historyLoading}
              action={() => void run(() => model.loadHistory(true))}
            />
          )}
          {state.historyLoading && (
            <Text accessibilityRole="progressbar" style={styles.text}>
              Loading pairing history…
            </Text>
          )}
        </View>
      }
    />
  );
}
