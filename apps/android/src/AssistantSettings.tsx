import { showDialog } from "./ConfirmDialog";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { ai_activate, ai_autopilot, ai_disconnect, ai_overview, type Api } from "@foxytail/sdk";
import {
  assistantActive,
  assistantConnectOptions,
  assistantConnectionError,
  assistantConnectionLabel,
  assistantConnectionName,
  assistantConnectionStatus,
  assistantProviderNames,
  assistantRecommendedLabel,
  type AssistantConnection,
  type AssistantOverview,
} from "@foxytail/features";
import { AssistantConnect } from "./AssistantConnect";
import { AssistantHistory } from "./AssistantHistory";
import { Choice } from "./Choice";
import { FloatingError } from "./FloatingError";
import { Button, Check, useStyles } from "./controls";
import { Icon } from "./Icon";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";
import { VoiceInput } from "./VoiceInput";

type Run = (work: () => Promise<void>) => Promise<void>;

function ConnectionRow({
  api,
  run,
  refresh,
  overview,
  connection,
  resume,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  overview: AssistantOverview;
  connection: AssistantConnection;
  resume: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const name = assistantProviderNames[connection.provider];
  const provider = overview.providers.find((option) => option.provider === connection.provider);
  const status = assistantConnectionStatus(connection);
  const color =
    status === "connected"
      ? palette.success
      : status === "failed"
        ? palette.danger
        : palette.warning;
  const disconnect = () =>
    showDialog(name, `${name} will be disconnected.`, [
      { text: "Cancel", style: "cancel" },
      {
        text: "Disconnect",
        style: "destructive",
        onPress: () =>
          void run(async () => {
            await ai_disconnect(api, { id: connection.id });
            await refresh();
          }),
      },
    ]);
  return (
    <View
      style={{
        gap: 6,
        padding: 16,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: palette.hairlineStrong,
        backgroundColor: palette.surface,
      }}
    >
      <View style={[styles.row, { gap: 12 }]}>
        <Text style={[styles.label, { fontWeight: "700" }]}>{name}</Text>
        <Text style={[styles.muted, { color }]}>{assistantConnectionLabel(connection)}</Text>
      </View>
      {provider && (
        <Text style={styles.muted}>
          {provider.vendor} · {provider.account}
          {provider.web_search && " · Web search"}
        </Text>
      )}
      {connection.state === "failed" && (
        <Text accessibilityRole="alert" style={styles.error}>
          {assistantConnectionError(connection)}
        </Text>
      )}
      <View style={[styles.row, { gap: 8 }]}>
        {connection.state !== "ready" && (
          <Button
            primary
            title={connection.state === "failed" ? "Try again" : "Continue"}
            action={resume}
          />
        )}
        <Button title="Disconnect" label={`Disconnect ${name}`} action={disconnect} />
      </View>
    </View>
  );
}

function ConnectStart({ connect }: { connect: () => void }) {
  const styles = useStyles();
  const palette = usePalette();
  return (
    <View style={{ alignItems: "center", gap: 16, paddingVertical: 40 }}>
      <Icon name="sparkles" size={36} color={palette.accent} />
      <Text accessibilityRole="header" style={styles.section}>
        Connect an AI provider
      </Text>
      <Button primary preferredFocus icon="plus" title="Connect AI" action={connect} />
    </View>
  );
}

function ActiveChoice({
  api,
  run,
  refresh,
  overview,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  overview: AssistantOverview;
}) {
  const styles = useStyles();
  const { ready, active } = assistantActive(overview);
  if (!active) return null;
  const choose = (connection: AssistantConnection, model: string | null) =>
    void run(async () => {
      await ai_activate(api, { connection: connection.id, model });
      await refresh();
    });
  return (
    <View style={styles.form}>
      <Choice
        label="Provider"
        value={active.id}
        options={ready.map((connection) => ({
          id: connection.id,
          label: assistantConnectionName(overview, connection),
        }))}
        change={(id) => {
          const chosen = ready.find((connection) => connection.id === id);
          if (chosen) choose(chosen, chosen.model ?? null);
        }}
      />
      <Choice
        label="Model"
        value={active.model ?? ""}
        disabled={!active.models.length}
        options={[
          { id: "", label: assistantRecommendedLabel(active) },
          ...active.models.map((model) => ({ id: model, label: model })),
        ]}
        change={(model) => choose(active, model || null)}
      />
      <Check
        label="Autopilot"
        value={overview.autopilot}
        change={(enabled) =>
          void run(async () => {
            await ai_autopilot(api, { enabled });
            await refresh();
          })
        }
      />
      <VoiceInput api={api} run={run} status={overview.speech} refresh={refresh} />
    </View>
  );
}

export function AssistantSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [overview, setOverview] = useState<AssistantOverview | null>(null);
  const [stale, setStale] = useState(false);
  const [connecting, setConnecting] = useState<{ resume: AssistantConnection | null } | null>(null);
  const refresh = useCallback(async () => {
    setOverview(await ai_overview(api));
    setStale(false);
  }, [api]);
  const changing =
    overview?.speech.state === "downloading" ||
    overview?.connections.some((connection) => connection.state === "signing_in");
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    const timer = setInterval(
      () => void refresh().catch(() => setStale(true)),
      changing ? 2_000 : 15_000,
    );
    return () => clearInterval(timer);
  }, [refresh, changing]);
  const connect = (resume: AssistantConnection | null) => setConnecting({ resume });
  return (
    <ScrollView contentContainerStyle={[styles.form, { paddingBottom: 32 }]}>
      {stale && (
        <FloatingError message="Status could not be refreshed." dismiss={() => setStale(false)} />
      )}
      {!overview ? (
        <Text accessibilityRole="progressbar" style={styles.text}>
          Loading…
        </Text>
      ) : overview.connections.length === 0 ? (
        <ConnectStart connect={() => connect(null)} />
      ) : (
        <>
          {assistantConnectOptions(overview).length > 0 && (
            <View style={styles.row}>
              <Button primary icon="plus" title="Connect AI" action={() => connect(null)} />
            </View>
          )}
          <Text accessibilityRole="header" style={styles.section}>
            Providers
          </Text>
          {overview.connections.map((connection) => (
            <ConnectionRow
              key={connection.id}
              api={api}
              run={run}
              refresh={refresh}
              overview={overview}
              connection={connection}
              resume={() => connect(connection)}
            />
          ))}
          <ActiveChoice api={api} run={run} refresh={refresh} overview={overview} />
          <AssistantHistory api={api} />
        </>
      )}
      {overview && connecting && (
        <AssistantConnect
          api={api}
          run={run}
          overview={overview}
          resume={connecting.resume}
          refresh={refresh}
          close={() => {
            setConnecting(null);
            void refresh().catch(() => setStale(true));
          }}
        />
      )}
    </ScrollView>
  );
}
