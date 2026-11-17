import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { downloader_reconnect, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { downloaderUpdate, type DownloaderDraft } from "@foxytail/features";
import { Text } from "../ThemedText";
import { Button, Field, listEndPadding, useStyles } from "../controls";
import { DownloaderStatus } from "../DownloaderStatus";
import { DownloaderVpn } from "./DownloaderVpn";

type Settings = components["schemas"]["DownloaderSettings"];
type Draft = Omit<DownloaderDraft, "port" | "connections"> & { port: string; connections: string };

function draftOf(settings: Settings): Draft {
  return {
    host: settings.host,
    port: String(settings.port),
    username: settings.username,
    password: "",
    connections: String(settings.connections),
    vpn: settings.vpn,
    vpnSecret: "",
    vpnCountry: settings.vpn_country ?? "",
  };
}

function within(value: string, lowest: number, highest: number) {
  const number = Number(value);
  return /^\d+$/.test(value) && number >= lowest && number <= highest;
}

function ready(draft: Draft, settings: Settings) {
  const keepSecret = settings.has_vpn_secret && settings.vpn === draft.vpn;
  return (
    Boolean(draft.host.trim() && draft.username.trim()) &&
    within(draft.port, 1, 65535) &&
    within(draft.connections, 1, 32) &&
    (settings.has_password || draft.password !== "") &&
    (draft.vpn === "none" || keepSecret || draft.vpnSecret.trim() !== "")
  );
}

export function DownloaderSettings({
  api,
  run,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [settings, setSettings] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    const value = await api.request<Settings>("/api/v1/downloader");
    setSettings(value);
    return value;
  }, [api]);
  useEffect(() => {
    void run(async () => setDraft(draftOf(await load())));
  }, [load, run]);
  useEffect(() => {
    if (settings?.state !== "connecting") return;
    const timer = setTimeout(() => void run(async () => void (await load())), 3000);
    return () => clearTimeout(timer);
  }, [load, run, settings]);
  if (!settings || !draft)
    return (
      <Text accessibilityRole="progressbar" style={styles.text}>
        Loading download settings
      </Text>
    );
  const work = (task: () => Promise<void>) => {
    setBusy(true);
    void run(async () => {
      try {
        await task();
      } finally {
        setBusy(false);
      }
    });
  };
  const save = () =>
    work(async () => {
      await api.request(
        "/api/v1/downloader",
        "PUT",
        downloaderUpdate({
          ...draft,
          port: Number(draft.port),
          connections: Number(draft.connections),
        }),
      );
      setDraft({ ...draft, password: "", vpnSecret: "" });
      await load();
    });
  const edit = (changes: Partial<Draft>) => setDraft({ ...draft, ...changes });
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      <DownloaderStatus
        settings={settings}
        speed={null}
        remaining={null}
        busy={busy}
        reconnect={() =>
          work(async () => {
            await downloader_reconnect(api);
            await load();
          })
        }
      />
      <Text accessibilityRole="header" style={styles.section}>
        News server
      </Text>
      <Field
        label="Server"
        value={draft.host}
        onChangeText={(host) => edit({ host })}
        maxLength={253}
        placeholder="news.example.com"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        editable={!busy}
      />
      <View style={[styles.row, { gap: 12, alignItems: "flex-start" }]}>
        <View style={{ flex: 1, minWidth: 120 }}>
          <Field
            label="Port"
            value={draft.port}
            onChangeText={(port) => edit({ port })}
            keyboardType="number-pad"
            maxLength={5}
            editable={!busy}
          />
        </View>
        <View style={{ flex: 1, minWidth: 120 }}>
          <Field
            label="Connections"
            value={draft.connections}
            onChangeText={(connections) => edit({ connections })}
            keyboardType="number-pad"
            maxLength={2}
            editable={!busy}
          />
        </View>
      </View>
      <Field
        label="Username"
        value={draft.username}
        onChangeText={(username) => edit({ username })}
        maxLength={1024}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        editable={!busy}
      />
      <Field
        label="Password"
        value={draft.password}
        onChangeText={(password) => edit({ password })}
        maxLength={4096}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        placeholder={settings.has_password ? "Unchanged" : undefined}
        editable={!busy}
      />
      <DownloaderVpn draft={draft} settings={settings} disabled={busy} change={edit} run={run} />
      <View style={styles.row}>
        <Button title="Save" primary disabled={!ready(draft, settings)} busy={busy} action={save} />
      </View>
    </ScrollView>
  );
}
