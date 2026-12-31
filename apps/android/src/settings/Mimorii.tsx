import { showDialog } from "../ConfirmDialog";
import { useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  disconnect_mimorii,
  connect_mimorii,
  update_mimorii_reporting,
  get_mimorii_connection,
  type Api,
} from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import {
  mimoriiDefaultUrl,
  mimoriiError,
  mimoriiFailure,
  mimoriiPolicy,
  mimoriiStatusLabel,
  type MimoriiPolicy,
} from "@foxytail/features";
import { Button, listEndPadding, useStyles } from "../controls";
import { ErrorNotice } from "../Notices";
import { Text } from "../ThemedText";
import { textStyles } from "../typography";
import { MimoriiEnrollment } from "./MimoriiEnrollment";
import { MimoriiMetrics } from "./MimoriiMetrics";

type ConnectionStatus = components["schemas"]["ConnectionStatus"];
type Run = (work: () => Promise<void>) => Promise<void>;

export function MimoriiSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [status, setStatus] = useState<ConnectionStatus | null>(null);
  const [baseUrl, setBaseUrl] = useState(mimoriiDefaultUrl);
  const [policy, setPolicy] = useState<MimoriiPolicy>({
    enabled: false,
    reportProblems: false,
    metrics: [],
  });
  const initialized = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (busy) return;
    let active = true;
    const refresh = async () => {
      try {
        const result = await get_mimorii_connection(api);
        if (!active) return;
        setStatus(result);
        if (!initialized.current) {
          setPolicy(mimoriiPolicy(result));
          initialized.current = true;
        }
        setLoadError(false);
      } catch {
        if (active) setLoadError(true);
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 15_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [api, busy, retry]);
  const attempt = async (work: () => Promise<void>, fallback: string) => {
    setBusy(true);
    setError("");
    try {
      await work();
      return true;
    } catch (failure) {
      setError(mimoriiFailure(failure, fallback));
      return false;
    } finally {
      setBusy(false);
    }
  };
  const connect = (code: string) =>
    attempt(async () => {
      setStatus(
        await connect_mimorii(api, {
          baseUrl: baseUrl.trim(),
          enrollmentCode: code.trim(),
          policy,
        }),
      );
    }, "Connection failed. Try again.");
  const disconnect = (current: ConnectionStatus) =>
    showDialog("Disconnect Mimorii", "Disconnect and pause this monitor in Mimorii?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Disconnect",
        style: "destructive",
        onPress: () =>
          void attempt(async () => {
            await disconnect_mimorii(api);
            setBaseUrl(current.baseUrl);
            setStatus({
              ...current,
              connected: false,
              lastAttemptAt: null,
              lastSentAt: null,
              lastError: null,
            });
          }, "Mimorii could not be disconnected. Try again."),
      },
    ]);
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      {!status ? (
        !loadError && (
          <Text accessibilityRole="progressbar" style={styles.text}>
            Loading…
          </Text>
        )
      ) : status.connected ? (
        <>
          <Text style={styles.label}>{mimoriiStatusLabel(status)}</Text>
          <Text style={styles.text}>{status.baseUrl}</Text>
          <View style={{ minHeight: textStyles.body.lineHeight * 2 }}>
            {status.lastError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {mimoriiError(status.lastError, "Health reports could not be sent. Check Mimorii.")}
              </Text>
            ) : (
              status.lastSentAt && (
                <Text style={styles.muted}>
                  {`Last report: ${new Date(status.lastSentAt).toLocaleString()}`}
                </Text>
              )
            )}
          </View>
          <View style={styles.row}>
            <Button title="Disconnect Mimorii" disabled={busy} action={() => disconnect(status)} />
          </View>
          <MimoriiMetrics
            policy={policy}
            available={status.availableMetrics}
            disabled={busy}
            change={setPolicy}
          />
          <View style={styles.row}>
            <Button
              primary
              title="Save reporting settings"
              busy={busy}
              action={() =>
                void attempt(async () => {
                  setStatus(await update_mimorii_reporting(api, policy));
                }, "Settings could not be saved. Try again.")
              }
            />
          </View>
        </>
      ) : (
        <MimoriiEnrollment
          status={status}
          baseUrl={baseUrl}
          setBaseUrl={setBaseUrl}
          policy={policy}
          setPolicy={setPolicy}
          busy={busy}
          connect={connect}
          run={run}
        />
      )}
      {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
      {loadError && status && (
        <ErrorNotice
          message="Connection status could not be refreshed."
          dismiss={() => setLoadError(false)}
        />
      )}
      {loadError && !status && (
        <View style={styles.form}>
          <Text accessibilityRole="alert" style={styles.error}>
            Connection status could not be loaded.
          </Text>
          <View style={styles.row}>
            <Button title="Retry" disabled={busy} action={() => setRetry((value) => value + 1)} />
          </View>
        </View>
      )}
    </ScrollView>
  );
}
