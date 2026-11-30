import { showDialog } from "./ConfirmDialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Platform, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Device } from "@foxytail/contracts";
import { ApiTokenCreation } from "./ApiTokenCreation";
import { Button, Chip, ChipRow, useStyles } from "./controls";
import { DeviceApproval } from "./DeviceApproval";
import { DeviceInvitation } from "./DeviceInvitation";
import { DeviceRow } from "./DeviceRow";
import { DeviceViewers } from "./DeviceViewers";
import { RemoteDeviceSettings } from "./RemoteDeviceSettings";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

export function DeviceSettings({
  api,
  admin,
  run,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const generation = useRef(0);
  const reading = useRef(0);
  const inFlight = useRef(false);
  const [devices, setDevices] = useState<Device[]>([]);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<Device | null>(null);
  const [configuring, setConfiguring] = useState<Device | null>(null);
  const [creatingToken, setCreatingToken] = useState(false);
  const [pairing, setPairing] = useState(false);
  const [method, setMethod] = useState<"code" | "invitation">("code");
  const [code, setCode] = useState<string>();
  const invitationCode = useCallback((value: string | undefined) => {
    setCode(value);
    if (value) setMethod("code");
  }, []);
  const account = devices.find((device) => device.current)?.account_id;
  const apiTokens = devices.filter((device) => device.api_token);
  const signedIn = devices.filter((device) => !device.api_token);
  const others = signedIn.filter(
    (device) => !device.current && !device.shared && device.account_id === account,
  );
  const refresh = useCallback(async () => {
    const current = generation.current;
    const read = ++reading.current;
    const devices = await api.request<Device[]>("/api/v1/devices");
    if (current === generation.current && read === reading.current)
      setDevices(devices.filter((device) => !device.revoked));
  }, [api]);
  useEffect(() => {
    void run(refresh);
    return () => {
      generation.current++;
    };
  }, [refresh, run]);
  function revoke(targets: Device[]) {
    if (inFlight.current) return;
    const current = generation.current;
    const single = targets.length === 1;
    const token = single && targets[0]!.api_token;
    inFlight.current = true;
    setBusy(true);
    showDialog(
      token ? "Revoke token" : single ? "Revoke device" : "Revoke other devices",
      token
        ? `Apps using ${targets[0]!.name} lose access immediately.`
        : single
          ? `Sign out ${targets[0]!.name}?`
          : `Sign out ${targets.length} other devices? This device stays signed in.`,
      [
        { text: "Cancel", style: "cancel", onPress: finish },
        {
          text: token ? "Revoke token" : single ? "Revoke device" : "Revoke devices",
          style: "destructive",
          onPress: () => {
            if (current !== generation.current) return;
            void run(async () => {
              try {
                for (const device of targets)
                  await api.request(`/api/v1/devices/${encodeURIComponent(device.id)}`, "DELETE");
              } finally {
                try {
                  if (current === generation.current) await refresh();
                } finally {
                  finish();
                }
              }
            });
          },
        },
      ],
    );
    function finish() {
      if (current !== generation.current) return;
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        data={signedIn}
        keyExtractor={(device) => device.id}
        ListHeaderComponent={
          <View style={styles.form}>
            <View style={styles.row}>
              <Button
                icon="plus"
                title="Pair device"
                disabled={busy}
                action={() => setPairing(true)}
              />
              <Button title="Refresh devices" disabled={busy} action={() => void run(refresh)} />
              {others.length > 1 && (
                <Button
                  destructive
                  title="Revoke other devices"
                  disabled={busy}
                  action={() => revoke(others)}
                />
              )}
            </View>
          </View>
        }
        renderItem={({ item }) => (
          <DeviceRow
            device={item}
            busy={busy}
            revoke={() => revoke([item])}
            editViewers={admin && item.shared ? () => setEditing(item) : undefined}
            openSettings={
              admin && item.settings && !item.current ? () => setConfiguring(item) : undefined
            }
          />
        )}
        ListFooterComponent={
          <View style={styles.form}>
            <Text accessibilityRole="header" style={styles.section}>
              API tokens
            </Text>
            <View style={styles.row}>
              <Button
                icon="plus"
                title="Create token"
                disabled={busy}
                action={() => setCreatingToken(true)}
              />
            </View>
            {apiTokens.map((token) => (
              <DeviceRow key={token.id} device={token} busy={busy} revoke={() => revoke([token])} />
            ))}
          </View>
        }
      />
      {pairing && (
        <ThemedModal title="Pair device" close={() => setPairing(false)}>
          <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
            {admin && (
              <ChipRow>
                <Chip
                  title="Device code"
                  selected={method === "code"}
                  action={() => setMethod("code")}
                />
                <Chip
                  title="Invitation"
                  selected={method === "invitation"}
                  action={() => setMethod("invitation")}
                />
              </ChipRow>
            )}
            {admin && (
              <View style={{ display: method === "invitation" ? "flex" : "none" }}>
                <DeviceInvitation api={api} onCode={invitationCode} />
              </View>
            )}
            {method === "code" && (
              <DeviceApproval api={api} admin={admin} initialCode={code} changed={refresh} />
            )}
          </ScrollView>
        </ThemedModal>
      )}
      {creatingToken && (
        <ApiTokenCreation api={api} created={refresh} close={() => setCreatingToken(false)} />
      )}
      {configuring && (
        <RemoteDeviceSettings
          api={api}
          device={configuring}
          run={run}
          close={() => {
            setConfiguring(null);
            void run(refresh);
          }}
        />
      )}
      {editing && (
        <DeviceViewers api={api} device={editing} close={() => setEditing(null)} saved={refresh} />
      )}
    </>
  );
}
