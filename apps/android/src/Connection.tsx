import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentRef,
  type ReactNode,
} from "react";
import {
  ActivityIndicator,
  AppState,
  Image,
  Platform,
  ScrollView,
  StyleSheet,
  View,
} from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { DeviceChallenge, SavedServer } from "@foxytail/sdk";
import { message, ServerDiscovery, type DevicePairingState } from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { Button, IconButton, Input, useStyles } from "./controls";
import { ErrorNotice } from "./Notices";
import { PairingCode } from "./PairingCode";
import { SavedServerOptions } from "./SavedServerOptions";
import { ServerTile } from "./ServerTile";
import { usePalette } from "./palette";
import { fontFamily, textStyles } from "./typography";

function Section({
  title,
  trailing,
  children,
}: {
  title: string;
  trailing?: ReactNode;
  children: ReactNode;
}) {
  const palette = usePalette();
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", minHeight: 32, gap: 8 }}>
        <Text
          accessibilityRole="header"
          style={[
            textStyles.small,
            {
              flex: 1,
              color: palette.muted,
              fontFamily,
              fontWeight: "700",
              letterSpacing: 1.2,
              textTransform: "uppercase",
            },
          ]}
        >
          {title}
        </Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

export function Connection({
  origin,
  changeOrigin,
  challenge,
  browserSignIn,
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
  challenge: DeviceChallenge | null;
  browserSignIn: boolean;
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
  const [target, setTarget] = useState<string | null>(null);
  const [options, setOptions] = useState<SavedServer | null>(null);
  const [discovery] = useState(
    () =>
      new ServerDiscovery(
        async () => JSON.parse(await Media.discoverServers()),
        () => Media.cancelServerDiscovery(),
      ),
  );
  const discovered = useSyncExternalStore(discovery.subscribe, discovery.getSnapshot);
  const addressRow = useRef<ComponentRef<typeof View> & { requestTVFocus(): void }>(null);
  const firstVisit = servers.length === 0;
  useEffect(() => {
    if (Platform.isTV && firstVisit) addressRow.current?.requestTVFocus();
  }, [firstVisit]);
  const pairingActive = challenge !== null || browserSignIn;
  const codeShown = !["cancelling", "saving", "connecting", "retry", "cancel_retry"].includes(
    pairing.phase,
  );
  const searchable = loaded && !failed && !pairingActive;
  useEffect(() => {
    if (searchable) void discovery.search();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") void discovery.cancel();
      else if (searchable) void discovery.search();
    });
    return () => {
      subscription.remove();
      void discovery.cancel();
    };
  }, [discovery, searchable]);
  const open = (address: string, expected?: string) => {
    if (discovered.searching) void discovery.cancel();
    setTarget(address);
    connect(address, expected);
  };
  const nearby = discovered.servers.filter(
    (server) =>
      !servers.some(
        (saved) => saved.server_id === server.server_id || saved.origin === server.origin,
      ),
  );
  const unavailable = failed || busy;
  const panel = {
    gap: 14,
    padding: Platform.isTV ? 20 : 18,
    borderRadius: metrics.panelRadius * 1.35,
    borderWidth: 1,
    borderColor: palette.hairlineStrong,
    backgroundColor: palette.surface,
    boxShadow: "0 30px 70px -24px #000000b3",
  };
  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ alignItems: "center", paddingVertical: Platform.isTV ? 12 : 16 }}
      keyboardShouldPersistTaps="handled"
    >
      <View style={{ width: "100%", maxWidth: Platform.isTV ? 640 : 560, gap: 22 }}>
        <View style={{ alignItems: "center", gap: 14, paddingTop: Platform.isTV ? 4 : 16 }}>
          <View
            style={{
              width: 88,
              height: 88,
              borderRadius: 44,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: palette.accentTint,
              borderWidth: 1,
              borderColor: palette.accentBorder,
              boxShadow: `0 0 60px 6px ${palette.accentGlow}`,
            }}
          >
            <Image
              source={require("./assets/foxytail-mark.png")}
              style={{ width: 48, height: 48 }}
              resizeMode="contain"
              accessible={false}
            />
          </View>
          <Text
            accessibilityRole="header"
            style={[textStyles.title, { color: palette.text, fontFamily, textAlign: "center" }]}
          >
            {challenge ? "Approve this device" : browserSignIn ? "Sign in" : "Connect to server"}
          </Text>
        </View>
        {browserSignIn ? (
          <View style={panel}>
            <Text style={[styles.muted, { textAlign: "center" }]}>
              {origin.replace(/^https?:\/\//, "")}
            </Text>
            <ActivityIndicator
              color={palette.accent}
              accessibilityLabel="Waiting for your browser"
            />
            <Button title="Cancel" disabled={busy} action={cancelPairing} />
          </View>
        ) : challenge ? (
          <View style={panel}>
            <Text style={[styles.muted, { textAlign: "center" }]}>
              {origin.replace(/^https?:\/\//, "")}
            </Text>
            {codeShown && pairing.error !== null && (
              <ErrorNotice message={message(pairing.error)} />
            )}
            <View>
              <View
                importantForAccessibility={codeShown ? "auto" : "no-hide-descendants"}
                style={!codeShown && { opacity: 0 }}
              >
                <PairingCode challenge={challenge} run={run} />
              </View>
              {!codeShown && (
                <View style={[StyleSheet.absoluteFill, { justifyContent: "center", gap: 14 }]}>
                  {pairing.error !== null && (
                    <Text
                      accessibilityRole="alert"
                      style={[styles.text, { color: palette.danger }]}
                    >
                      {message(pairing.error)}
                    </Text>
                  )}
                  {pairing.phase === "retry" ? (
                    <Button primary preferredFocus title="Retry connection" action={retryPairing} />
                  ) : (
                    pairing.phase !== "cancel_retry" && (
                      <ActivityIndicator
                        color={palette.accent}
                        accessibilityLabel={
                          pairing.phase === "cancelling" ? "Cancelling pairing" : "Connecting"
                        }
                      />
                    )
                  )}
                </View>
              )}
            </View>
            <Button
              title={pairing.phase === "cancel_retry" ? "Retry cancellation" : "Cancel"}
              disabled={busy}
              action={cancelPairing}
            />
          </View>
        ) : !loaded ? (
          <ActivityIndicator color={palette.accent} />
        ) : (
          <>
            {failed && (
              <View style={panel}>
                <Text accessibilityRole="alert" style={styles.text}>
                  Saved servers could not be read.
                </Text>
                <View style={styles.row}>
                  <Button preferredFocus title="Try again" action={reload} disabled={busy} />
                  <Button destructive title="Reset saved servers" action={reset} disabled={busy} />
                </View>
              </View>
            )}
            {servers.length > 0 && (
              <Section title="Saved">
                {servers.map((server, index) => (
                  <ServerTile
                    key={server.origin}
                    name={server.name}
                    origin={server.origin}
                    connecting={busy && target === server.origin}
                    disabled={unavailable}
                    preferredFocus={index === 0}
                    connect={() => open(server.origin, server.server_id)}
                    options={() => setOptions(server)}
                  />
                ))}
              </Section>
            )}
            <Section title="Server URL">
              <View
                ref={addressRow}
                collapsable={false}
                style={{
                  flexDirection: "row",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 8,
                  marginRight: -4,
                }}
              >
                <Input
                  style={{ flex: 1, minWidth: 220, marginVertical: 0 }}
                  accessibilityLabel="Server URL"
                  placeholder="https://media.example.com"
                  value={origin}
                  onChangeText={changeOrigin}
                  autoCapitalize="none"
                  autoCorrect={false}
                  keyboardType="url"
                  returnKeyType="go"
                  editable={!busy}
                  onSubmitEditing={() => {
                    if (origin.trim() && !unavailable) open(origin.trim());
                  }}
                />
                <Button
                  primary
                  title="Connect"
                  busy={busy && target === origin.trim()}
                  disabled={unavailable || !origin.trim()}
                  action={() => open(origin.trim())}
                />
              </View>
              {canScan && (
                <View style={{ marginHorizontal: -4 }}>
                  <Button
                    title="Scan QR code"
                    disabled={unavailable}
                    action={() => {
                      if (discovered.searching) void discovery.cancel();
                      scan();
                    }}
                  />
                </View>
              )}
            </Section>
            {offline && <Button icon="offline" title="Play offline" action={offline} />}
            {!failed && (
              <Section
                title="On this network"
                trailing={
                  discovered.searching || discovered.cancelling ? (
                    <View style={styles.iconButton}>
                      <ActivityIndicator
                        size={20}
                        color={palette.muted}
                        accessibilityLabel="Searching"
                      />
                    </View>
                  ) : (
                    <IconButton
                      icon="refresh"
                      label="Search again"
                      disabled={busy}
                      action={() => void discovery.search()}
                    />
                  )
                }
              >
                {nearby.map((server, index) => (
                  <ServerTile
                    key={server.origin}
                    name={server.name}
                    origin={server.origin}
                    connecting={busy && target === server.origin}
                    disabled={unavailable}
                    preferredFocus={servers.length === 0 && index === 0}
                    connect={() => open(server.origin, server.server_id)}
                  />
                ))}
                {discovered.error !== "" && (
                  <Text accessibilityRole="alert" style={styles.muted}>
                    {discovered.error}
                  </Text>
                )}
                {discovered.complete && nearby.length === 0 && (
                  <Text style={styles.muted}>
                    {discovered.servers.length ? "No other servers found." : "No servers found."}
                  </Text>
                )}
              </Section>
            )}
          </>
        )}
      </View>
      {options && (
        <SavedServerOptions
          server={options}
          busy={busy}
          close={() => setOptions(null)}
          connect={open}
          forget={forget}
          rename={rename}
          run={run}
        />
      )}
    </ScrollView>
  );
}
