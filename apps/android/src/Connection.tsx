import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ActivityIndicator, AppState, FlatList, Platform, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { PairingChallenge } from "@foxytail/contracts";
import type { SavedServer } from "@foxytail/sdk";
import { message, ServerDiscovery, type DevicePairingState } from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { Button, Field, useStyles } from "./controls";
import { PairingCode } from "./PairingCode";
import { usePalette } from "./palette";

export function Connection({
  origin,
  changeOrigin,
  challenge,
  pairing,
  retryPairing,
  cancelPairing,
  servers,
  loaded,
  failed,
  busy,
  connect,
  forget,
  rename,
  reset,
  reload,
  canScan,
  scan,
  run,
  offline,
}: {
  origin: string;
  changeOrigin: (value: string) => void;
  challenge: PairingChallenge | null;
  pairing: DevicePairingState;
  retryPairing: () => void;
  cancelPairing: () => void;
  servers: SavedServer[];
  loaded: boolean;
  failed: boolean;
  busy: boolean;
  connect: (origin: string, expected?: string) => void;
  forget: (server: SavedServer) => void;
  rename: (server: SavedServer, name: string) => Promise<void>;
  reset: () => void;
  reload: () => void;
  canScan: boolean;
  scan: () => void;
  run: (work: () => Promise<void>) => Promise<void>;
  offline?: () => void;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const card = {
    backgroundColor: palette.surface,
    borderRadius: metrics.panelRadius,
    borderWidth: 1,
    borderColor: palette.hairlineStrong,
    padding: Platform.isTV ? 28 : 22,
    marginBottom: 16,
  };
  const [editing, setEditing] = useState<SavedServer | null>(null);
  const [address, setAddress] = useState("");
  const [renaming, setRenaming] = useState<SavedServer | null>(null);
  const [name, setName] = useState("");
  const [hint, setHint] = useState<{ origin: string; serverId: string } | null>(null);
  const [discovery] = useState(
    () =>
      new ServerDiscovery(
        async () => JSON.parse(await Media.discoverServers()),
        () => Media.cancelServerDiscovery(),
      ),
  );
  const discovered = useSyncExternalStore(discovery.subscribe, discovery.getSnapshot);
  const discoveryBusy = discovered.searching || discovered.cancelling;
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") void discovery.cancel();
    });
    return () => {
      subscription.remove();
      void discovery.cancel();
    };
  }, [discovery]);
  return (
    <FlatList
      style={{ flex: 1 }}
      contentContainerStyle={{
        width: "100%",
        maxWidth: 520,
        alignSelf: "center",
        paddingTop: Platform.isTV ? 28 : 8,
        paddingBottom: 24,
      }}
      keyboardShouldPersistTaps="handled"
      data={servers}
      keyExtractor={(server) => server.origin}
      ListHeaderComponent={
        <View style={[styles.form, card, { boxShadow: "0 30px 70px -20px #000000b3" }]}>
          <Text
            accessibilityRole="header"
            style={[styles.section, { fontSize: 24, lineHeight: 30 }]}
          >
            Connect to server
          </Text>
          {!loaded && <ActivityIndicator accessibilityLabel="Loading saved servers" />}
          <Field
            label="Server URL"
            value={origin}
            onChangeText={(value) => {
              setHint(null);
              changeOrigin(value);
            }}
            autoCapitalize="none"
            keyboardType="url"
            editable={!busy && !challenge}
          />
          {!challenge && (
            <Button
              primary
              title="Connect"
              disabled={!loaded || failed || busy || discoveryBusy}
              action={() => connect(origin, hint?.origin === origin ? hint.serverId : undefined)}
            />
          )}
          {canScan && !challenge && (
            <Button title="Scan server QR" disabled={!loaded || failed || busy} action={scan} />
          )}
          {offline && !challenge && <Button title="Play offline" action={offline} />}
          {!challenge && (
            <>
              <Button
                title={
                  discovered.cancelling
                    ? "Stopping…"
                    : discovered.searching
                      ? "Searching…"
                      : "Find servers"
                }
                disabled={!loaded || failed || busy || discoveryBusy}
                action={() => void discovery.search()}
              />
              {discovered.searching && (
                <Button title="Cancel search" action={() => void discovery.cancel()} />
              )}
              {discovered.error !== "" && (
                <Text accessibilityRole="alert" style={styles.text}>
                  {discovered.error}
                </Text>
              )}
              {discovered.complete && discovered.servers.length === 0 && (
                <Text style={styles.text}>No servers found. Enter a server URL.</Text>
              )}
              {discovered.servers.map((server) => (
                <View key={server.origin}>
                  <Text selectable style={styles.text}>
                    {server.origin}
                  </Text>
                  <Button
                    title={server.name}
                    label={`Use ${server.origin}`}
                    selected={hint?.origin === server.origin}
                    disabled={busy}
                    action={() => {
                      changeOrigin(server.origin);
                      setHint({ origin: server.origin, serverId: server.server_id });
                    }}
                  />
                </View>
              ))}
            </>
          )}
          {failed && (
            <View style={styles.row}>
              <Button title="Retry saved servers" action={reload} disabled={busy} />
              <Button title="Reset saved servers" action={reset} disabled={busy} />
            </View>
          )}
          {challenge && (
            <>
              {pairing.error !== null && (
                <Text
                  accessibilityRole="alert"
                  style={[styles.text, { color: theme.colors.danger }]}
                >
                  {message(pairing.error)}
                </Text>
              )}
              {pairing.phase === "cancelling" ? (
                <ActivityIndicator accessibilityLabel="Cancelling pairing" />
              ) : pairing.phase === "saving" || pairing.phase === "connecting" ? (
                <ActivityIndicator accessibilityLabel="Connecting" />
              ) : pairing.phase === "retry" ? (
                <Button title="Retry connection" action={retryPairing} />
              ) : pairing.phase === "cancel_retry" ? null : (
                <PairingCode challenge={challenge} run={run} />
              )}
              <Button
                title={pairing.phase === "cancel_retry" ? "Retry cancellation" : "Cancel pairing"}
                disabled={busy}
                action={cancelPairing}
              />
            </>
          )}
        </View>
      }
      renderItem={({ item: server }) => (
        <View style={[card, { gap: 4 }]}>
          <Text style={styles.section}>{server.name}</Text>
          <Text selectable style={styles.muted}>
            {server.origin}
          </Text>
          <View style={styles.row}>
            <Button
              title="Connect"
              label={`Connect to ${server.origin}`}
              disabled={busy || failed}
              action={() => connect(server.origin, server.server_id)}
            />
            <Button
              title="Rename"
              label={`Rename server ${server.origin}`}
              disabled={busy || failed}
              action={() => {
                setEditing(null);
                setRenaming(server);
                setName(server.name);
              }}
            />
            <Button
              title="Change address"
              label={`Change address for ${server.origin}`}
              disabled={busy || failed}
              action={() => {
                setRenaming(null);
                setEditing(server);
                setAddress(server.origin);
              }}
            />
            <Button
              title="Forget server"
              label={`Forget server ${server.origin}`}
              disabled={busy}
              action={() => forget(server)}
            />
          </View>
          {renaming?.origin === server.origin && (
            <View>
              <Field
                label="Server name"
                value={name}
                onChangeText={setName}
                maxLength={200}
                editable={!busy}
              />
              <View style={styles.row}>
                <Button
                  title="Save name"
                  disabled={busy || failed || !name.trim()}
                  action={() =>
                    void run(async () => {
                      await rename(server, name);
                      setRenaming(null);
                    })
                  }
                />
                <Button title="Cancel rename" disabled={busy} action={() => setRenaming(null)} />
              </View>
            </View>
          )}
          {editing?.origin === server.origin && (
            <View>
              <Field
                label="New server URL"
                value={address}
                onChangeText={setAddress}
                autoCapitalize="none"
                keyboardType="url"
                editable={!busy}
              />
              <Button
                title="Connect at new address"
                disabled={busy || failed || !address}
                action={() => connect(address, server.server_id)}
              />
              <Button
                title="Cancel address change"
                disabled={busy}
                action={() => setEditing(null)}
              />
            </View>
          )}
        </View>
      )}
    />
  );
}
