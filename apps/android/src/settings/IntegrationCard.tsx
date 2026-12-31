import { showDialog } from "../ConfirmDialog";
import { useEffect, useMemo, useState, useSyncExternalStore, type ReactNode } from "react";
import { View } from "react-native";
import { delete_integration, set_integration_enabled, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import { IntegrationCheck, message, type IntegrationDiagnostic } from "@foxytail/features";
import { ErrorNotice } from "../Notices";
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
    [api, integration.id, integration.kind, integration.enabled, integration.baseUrl],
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
        await set_integration_enabled(api, { id: integration.id }, { enabled });
        await refresh();
      } finally {
        setEnabledDraft(null);
      }
    });
  };
  const remove = () =>
    showDialog(`Remove ${integration.name}?`, undefined, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Remove",
        style: "destructive",
        onPress: () =>
          void run(async () => {
            await delete_integration(api, { id: integration.id });
            await refresh();
          }),
      },
    ]);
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
        <View
          style={[styles.row, { flexWrap: "nowrap", gap: 12, justifyContent: "space-between" }]}
        >
          <Text style={[styles.section, { flexShrink: 1 }]}>{integration.name}</Text>
          {status && (
            <Text accessibilityLiveRegion="polite" style={styles.label}>
              {status}
            </Text>
          )}
        </View>
        <Text style={styles.muted}>{detail}</Text>
      </View>
      <Check
        label="Enabled"
        value={enabledDraft ?? integration.enabled}
        disabled={enabledDraft !== null}
        change={toggle}
      />
      {integration.enabled && current?.failure && <ErrorNotice message={current.failure} />}
      <ActionRow>
        {actions}
        {state.running ? (
          <Button
            title="Cancel test"
            alternatives={["Test connection"]}
            busy={state.cancelling}
            action={() =>
              void run(async () => {
                const diagnostic = await check.cancel();
                if (diagnostic) setOutcome({ check, diagnostic, failure: "" });
              })
            }
          />
        ) : (
          <Button
            title="Test connection"
            alternatives={["Cancel test"]}
            disabled={!integration.enabled}
            action={test}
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
