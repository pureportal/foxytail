import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import { set_integration_enabled, type Api } from "@foxytail/sdk";
import type { Integration } from "@foxytail/contracts";
import {
  IntegrationCheck,
  message,
  metadataProviderNeedsSetup,
  enableMetadataProvider,
  type IntegrationDiagnostic,
  type MetadataProvider,
} from "@foxytail/features";
import { ActionRow, Button, Check, useStyles } from "../../controls";
import { usePalette } from "../../palette";
import { ErrorNotice } from "../../Notices";
import { Text } from "../../ThemedText";
import { ProviderEdit, ProviderSetup } from "./MetadataProviderForm";
import type { Run } from "./actions";
import { useAdvanced } from "../advanced";

type Outcome = {
  check: IntegrationCheck;
  diagnostic: IntegrationDiagnostic | null;
  failure: string;
};

function ProviderTitle({
  name,
  detail,
  status,
}: {
  name: string;
  detail: string;
  status?: { label: string; color: string } | null;
}) {
  const styles = useStyles();
  return (
    <View style={{ gap: 2 }}>
      <View style={[styles.row, { flexWrap: "nowrap", gap: 12, justifyContent: "space-between" }]}>
        <Text accessibilityRole="header" style={[styles.section, { flexShrink: 1 }]}>
          {name}
        </Text>
        {status && (
          <Text accessibilityLiveRegion="polite" style={[styles.muted, { color: status.color }]}>
            {status.label}
          </Text>
        )}
      </View>
      <Text style={styles.muted}>{detail}</Text>
    </View>
  );
}

export function ConfiguredProvider({
  api,
  provider,
  integration,
  run,
  refresh,
}: {
  api: Api;
  provider: MetadataProvider;
  integration: Integration;
  run: Run;
  refresh: () => Promise<void>;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const check = useMemo(
    () => new IntegrationCheck(api, integration.id, integration.kind),
    [api, integration.id, integration.kind, integration.enabled, integration.baseUrl],
  );
  const state = useSyncExternalStore(check.subscribe, check.getSnapshot);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [enabledDraft, setEnabledDraft] = useState<boolean | null>(null);
  const [editing, setEditing] = useState(false);
  const advanced = useAdvanced();
  const current = outcome?.check === check ? outcome : null;
  useEffect(() => () => check.clear(), [check]);
  const test = () => {
    setOutcome(null);
    check.test().then(
      (diagnostic) => diagnostic && setOutcome({ check, diagnostic, failure: "" }),
      (error) => setOutcome({ check, diagnostic: null, failure: message(error) }),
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
  const status = !integration.enabled
    ? null
    : state.running
      ? { label: "Checking…", color: palette.warning }
      : current?.diagnostic
        ? { label: "Connected", color: palette.success }
        : current?.failure
          ? { label: "Not connected", color: palette.danger }
          : null;
  return (
    <View style={[styles.item, { gap: 8 }]}>
      <ProviderTitle name={integration.name} detail={provider.detail} status={status} />
      {current?.failure && !state.running && <ErrorNotice message={current.failure} />}
      <Check
        label="Enabled"
        value={enabledDraft ?? integration.enabled}
        disabled={enabledDraft !== null}
        change={toggle}
      />
      <ActionRow>
        {(advanced || provider.keyUrl) && (
          <Button
            title="Edit"
            icon="edit"
            label={`Edit ${provider.name}`}
            action={() => setEditing(true)}
          />
        )}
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
      </ActionRow>
      {editing && (
        <ProviderEdit
          api={api}
          provider={provider}
          integration={integration}
          refresh={refresh}
          close={() => setEditing(false)}
        />
      )}
    </View>
  );
}

export function UnconfiguredProvider({
  api,
  provider,
  run,
  refresh,
}: {
  api: Api;
  provider: MetadataProvider;
  run: Run;
  refresh: () => Promise<void>;
}) {
  const styles = useStyles();
  const [asking, setAsking] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editing, setEditing] = useState(false);
  const advanced = useAdvanced();
  const enable = () => {
    if (metadataProviderNeedsSetup(provider)) {
      setAsking(true);
      return;
    }
    setSaving(true);
    void run(async () => {
      try {
        await enableMetadataProvider(api, provider);
        await refresh();
      } finally {
        setSaving(false);
      }
    });
  };
  return (
    <View style={[styles.item, { gap: 8 }]}>
      <ProviderTitle name={provider.name} detail={provider.detail} />
      <Check label="Enabled" value={saving || asking} disabled={saving} change={enable} />
      <ActionRow>
        {advanced && (
          <Button
            title="Edit"
            icon="edit"
            label={`Edit ${provider.name}`}
            action={() => setEditing(true)}
          />
        )}
      </ActionRow>
      {asking && (
        <ProviderSetup
          api={api}
          provider={provider}
          refresh={refresh}
          close={() => setAsking(false)}
        />
      )}
      {editing && (
        <ProviderEdit
          api={api}
          provider={provider}
          refresh={refresh}
          close={() => setEditing(false)}
        />
      )}
    </View>
  );
}
