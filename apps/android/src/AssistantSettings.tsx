import { useCallback, useEffect, useState } from "react";
import { Alert, Image, Linking, Platform, ScrollView, View } from "react-native";
import {
  ai_activate,
  ai_autopilot,
  ai_connect,
  ai_disconnect,
  ai_history,
  ai_overview,
  ai_sign_in_code,
  type Api,
} from "@foxytail/sdk";
import {
  assistantActive,
  assistantConnectionError,
  assistantConnectionLabel,
  assistantConnectionName,
  assistantConnectionStatus,
  assistantRecommendedLabel,
  assistantRunOutcome,
  assistantSignInLabel,
  assistantTaskLabels,
  assistantVendors,
  type AssistantConnection,
  type AssistantOverview,
  type AssistantProvider,
  type AssistantRun,
} from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { Choice } from "./Choice";
import { Button, Check, Field, useStyles } from "./controls";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";

type Run = (work: () => Promise<void>) => Promise<void>;

function SignInStep({
  api,
  run,
  refresh,
  connection,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  connection: AssistantConnection;
}) {
  const styles = useStyles();
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const step = connection.sign_in;
  const url = step?.url;
  useEffect(() => {
    if (!Platform.isTV || !url) return;
    let active = true;
    setQr("");
    void run(async () => {
      const encoded = await Media.connectionQrCode(url);
      if (active) setQr(encoded);
    });
    return () => {
      active = false;
    };
  }, [url, run]);
  if (!step || step.phase !== "waiting" || !url)
    return <Text style={styles.muted}>{assistantSignInLabel(connection)}</Text>;
  const redirect = connection.provider === "openrouter";
  return (
    <View style={styles.form}>
      <View style={[styles.row, { gap: 16 }]}>
        {qr !== "" && (
          <Image
            source={{ uri: qr }}
            style={{ width: 160, height: 160 }}
            resizeMode="contain"
            accessible={false}
          />
        )}
        <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
          {step.code && (
            <Text
              selectable={!Platform.isTV}
              accessibilityLabel="Sign-in code"
              style={[styles.heading, { fontSize: 32, letterSpacing: 3, marginVertical: 0 }]}
            >
              {step.code}
            </Text>
          )}
          {Platform.isTV && (
            <Text selectable={false} style={styles.muted}>
              {url}
            </Text>
          )}
        </View>
      </View>
      {!Platform.isTV && (
        <Button
          title={redirect ? "Continue to OpenRouter" : "Open sign-in page"}
          primary
          action={() => void run(() => Linking.openURL(url))}
        />
      )}
      {!step.code && !redirect && (
        <>
          <Field
            label="Code"
            value={code}
            onChangeText={setCode}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={2048}
          />
          <Button
            title="Continue"
            disabled={!code.trim()}
            action={() =>
              void run(async () => {
                await ai_sign_in_code(api, { id: connection.id }, { code });
                setCode("");
                await refresh();
              })
            }
          />
        </>
      )}
      {step.code_rejected && (
        <Text style={styles.error}>
          Code not accepted. Copy the newest code from the sign-in page.
        </Text>
      )}
    </View>
  );
}

function ApiKeyForm({
  api,
  run,
  refresh,
  provider,
  close,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  provider: AssistantProvider;
  close: () => void;
}) {
  const styles = useStyles();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.form}>
      <Field
        label="API key"
        value={key}
        onChangeText={setKey}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={512}
      />
      <View style={[styles.row, { gap: 8 }]}>
        <Button
          title="Connect"
          primary
          busy={busy}
          disabled={!key.trim()}
          action={() => {
            setBusy(true);
            void run(async () => {
              try {
                await ai_connect(api, { provider: provider.provider, api_key: key });
                await refresh();
                close();
              } finally {
                setBusy(false);
              }
            });
          }}
        />
        <Button title="Cancel" action={close} />
        {provider.key_page && !Platform.isTV && (
          <Button
            title="Get an API key"
            action={() => void run(() => Linking.openURL(provider.key_page!))}
          />
        )}
      </View>
      {provider.key_page && Platform.isTV && <Text style={styles.muted}>{provider.key_page}</Text>}
    </View>
  );
}

function MethodRow({
  api,
  run,
  refresh,
  provider,
  connection,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  provider: AssistantProvider;
  connection: AssistantConnection | undefined;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [asking, setAsking] = useState(false);
  const label = assistantConnectionLabel(connection);
  const status = assistantConnectionStatus(connection);
  const color =
    status === "connected"
      ? palette.success
      : status === "failed"
        ? palette.danger
        : status === "checking"
          ? palette.warning
          : palette.muted;
  const connect = () => {
    if (provider.access === "api_key") {
      setAsking(true);
      return;
    }
    void run(async () => {
      await ai_connect(api, { provider: provider.provider });
      await refresh();
    });
  };
  const disconnect = () => {
    if (!connection) return;
    Alert.alert(
      provider.vendor,
      connection.state === "signing_in"
        ? `Sign-in to ${provider.vendor} will stop.`
        : `${provider.vendor} (${provider.account}) will be disconnected.`,
      [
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
      ],
      { cancelable: true },
    );
  };
  return (
    <View style={{ gap: 10, paddingVertical: 8 }}>
      <View style={[styles.row, { gap: 12 }]}>
        <Text style={[styles.label, { fontWeight: "700" }]}>{provider.account}</Text>
        {label && <Text style={[styles.muted, { color }]}>{label}</Text>}
      </View>
      {connection?.state === "failed" && (
        <Text style={styles.error}>{assistantConnectionError(connection)}</Text>
      )}
      {connection?.state === "signing_in" && (
        <SignInStep api={api} run={run} refresh={refresh} connection={connection} />
      )}
      {asking ? (
        <ApiKeyForm
          api={api}
          run={run}
          refresh={refresh}
          provider={provider}
          close={() => setAsking(false)}
        />
      ) : (
        <View style={[styles.row, { gap: 8 }]}>
          {!connection || connection.state === "failed" ? (
            <Button
              title={
                connection
                  ? "Try again"
                  : provider.access === "api_key"
                    ? "Add API key"
                    : Platform.isTV
                      ? "Sign in"
                      : "Sign in with browser"
              }
              primary={!connection}
              action={connect}
            />
          ) : (
            <Button title="Disconnect" action={disconnect} />
          )}
        </View>
      )}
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
    </View>
  );
}

export function AssistantSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const palette = usePalette();
  const [overview, setOverview] = useState<AssistantOverview | null>(null);
  const [stale, setStale] = useState(false);
  const [history, setHistory] = useState<AssistantRun[]>([]);
  const refresh = useCallback(async () => {
    const [current, runs] = await Promise.all([ai_overview(api), ai_history(api, {})]);
    setOverview(current);
    setHistory(runs.runs.slice(0, 20));
    setStale(false);
  }, [api]);
  const signingIn = overview?.connections.some((connection) => connection.state === "signing_in");
  useEffect(() => {
    void run(refresh);
  }, [run, refresh]);
  useEffect(() => {
    const timer = setInterval(
      () => void refresh().catch(() => setStale(true)),
      signingIn ? 2_000 : 15_000,
    );
    return () => clearInterval(timer);
  }, [refresh, signingIn]);
  return (
    <ScrollView contentContainerStyle={[styles.form, { paddingBottom: 32 }]}>
      {stale && <Text style={styles.error}>Status could not be refreshed.</Text>}
      {!overview ? (
        <Text accessibilityRole="progressbar" style={styles.text}>
          Loading…
        </Text>
      ) : (
        <>
          <ActiveChoice api={api} run={run} refresh={refresh} overview={overview} />
          {assistantVendors(overview).map(({ vendor, methods }) => (
            <View
              key={vendor}
              style={{
                gap: 4,
                padding: 16,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: palette.hairlineStrong,
                backgroundColor: palette.surface,
              }}
            >
              <Text accessibilityRole="header" style={styles.section}>
                {vendor}
              </Text>
              {methods.map(({ provider, connection }) => (
                <MethodRow
                  key={provider.provider}
                  api={api}
                  run={run}
                  refresh={refresh}
                  provider={provider}
                  connection={connection}
                />
              ))}
            </View>
          ))}
          {history.length > 0 && (
            <View style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={styles.section}>
                History
              </Text>
              {history.map((entry) => {
                const outcome = assistantRunOutcome(entry);
                return (
                  <View key={entry.id} style={{ gap: 2, paddingVertical: 6 }}>
                    <Text style={[styles.label, { fontWeight: "700" }]}>{entry.title}</Text>
                    <Text
                      style={[
                        styles.muted,
                        outcome.status === "failed" && { color: palette.danger },
                        outcome.status === "done" && { color: palette.success },
                      ]}
                    >
                      {`${assistantTaskLabels[entry.task]} · ${outcome.label} · ${new Date(entry.created_at).toLocaleString()}`}
                    </Text>
                    {entry.summary && <Text style={styles.text}>{entry.summary}</Text>}
                  </View>
                );
              })}
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}
