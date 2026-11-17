import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { Alert, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { IntegrationCheck, message, type IntegrationDiagnostic } from "@foxytail/features";
import { Text } from "../ThemedText";
import { ActionRow, Button, Check, useStyles } from "../controls";

type Outcome = {
  check: IntegrationCheck;
  diagnostic: IntegrationDiagnostic | null;
  failure: string;
};

export function IntegrationCard({
  api,
  integration,
  run,
  refresh,
  detail,
  actions,
}: {
  api: Api;
  integration: Integration;
  run: (work: () => Promise<void>) => Promise<void>;
  refresh: () => Promise<void>;
  detail: string;
  actions?: ReactNode;
}) {
  const styles = useStyles();
  const check = useMemo(
    () => new IntegrationCheck(api, integration.id, integration.kind),
    [api, integration.id, integration.kind, integration.enabled, integration.base_url],
  );
  const state = useSyncExternalStore(check.subscribe, check.getSnapshot);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const current = outcome?.check === check ? outcome : null;
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  useEffect(() => () => check.clear(), [check]);
  const test = () => {
    setOutcome(null);
    check.test().then(
      (diagnostic) => diagnostic && setOutcome({ check, diagnostic, failure: "" }),
      (error: unknown) => setOutcome({ check, diagnostic: null, failure: message(error) }),
    );
  };
  const toggle = (enabled: boolean) => {
    setEnabledDraft(enabled);
    void run(async () => {
      try {
        await api.request(`/api/v1/integrations/${integration.id}`, "PATCH", { enabled });
        await refresh();
      } finally {
        setEnabledDraft(null);
      }
    });
  };
  const remove = () =>
    Alert.alert(
      `Remove ${integration.name}?`,
      undefined,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              await api.request(`/api/v1/integrations/${integration.id}`, "DELETE");
              await refresh();
            }),
        },
      ],
      { cancelable: true },
    );
  const status = !integration.enabled
    ? null
    : state.running
      ? "Checking…"
      : current?.diagnostic
        ? "Connected"
        : current?.failure
          ? "Not connected"
          : null;
  return (
    <View style={[styles.item, { gap: 8 }]}>
      <View style={{ gap: 2 }}>
        <Text style={styles.section}>{integration.name}</Text>
        <Text style={styles.muted}>{detail}</Text>
        {status && (
          <Text accessibilityLiveRegion="polite" style={styles.label}>
            {status}
          </Text>
        )}
      </View>
      <Check
        label="Enabled"
        value={enabledDraft ?? integration.enabled}
        disabled={enabledDraft !== null}
        change={toggle}
      />
      {integration.enabled && current?.failure && (
        <Text style={styles.error}>{current.failure}</Text>
      )}
      <ActionRow>
        {actions}
        {integration.enabled && (
          <Button
            title={state.running ? "Testing…" : "Test connection"}
            busy={state.running}
            action={test}
          />
        )}
        {state.running && (
          <Button
            title={state.cancelling ? "Cancelling…" : "Cancel test"}
            disabled={state.cancelling}
            action={() =>
              void run(async () => {
                const diagnostic = await check.cancel();
                if (diagnostic) setOutcome({ check, diagnostic, failure: "" });
              })
            }
          />
        )}
        <Button
          destructive
          icon="trash"
          title="Remove"
          label={`Remove ${integration.name}`}
          action={remove}
        />
      </ActionRow>
    </View>
  );
}
