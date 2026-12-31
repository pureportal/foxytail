import { showDialog } from "./ConfirmDialog";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Platform, ScrollView, View } from "react-native";
import { allPages, list_devices, sign_out_device, type Api } from "@foxytail/sdk";
import type { Device } from "@foxytail/contracts";
import { AccessTokenCreation } from "./AccessTokenCreation";
import { Button, Chip, ChipRow, Loading, useStyles } from "./controls";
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
  const [settled, setSettled] = useState(false);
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
  const account = devices.find((device) => device.current)?.accountId;
  const others = devices.filter(
    (device) => !device.current && !device.shared && device.accountId === account,
  );
  const refresh = useCallback(async () => {
    const current = generation.current;
    const read = ++reading.current;
    const devices = await allPages((query) => list_devices(api, query));
    if (current === generation.current && read === reading.current)
      setDevices(devices.filter((device) => !device.revoked));
  }, [api]);
  useEffect(() => {
    void run(refresh).finally(() => setSettled(true));
    return () => {
      generation.current++;
    };
  }, [refresh, run]);
  function revoke(targets: Device[]) {
    if (inFlight.current) return;
    const current = generation.current;
    const single = targets.length === 1;
    inFlight.current = true;
    setBusy(true);
    showDialog(
      single ? "Revoke device" : "Revoke other devices",
      single
        ? `Sign out ${targets[0]!.name}?`
        : `Sign out ${targets.length} other devices? This device stays signed in.`,
      [
        { text: "Cancel", style: "cancel", onPress: finish },
        {
          text: single ? "Revoke device" : "Revoke devices",
          style: "destructive",
          onPress: () => {
            if (current !== generation.current) return;
            void run(async () => {
              try {
                for (const device of targets) await sign_out_device(api, { id: device.id });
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
        data={devices}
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
          settled ? (
            <View style={styles.form}>
              <Text accessibilityRole="header" style={styles.section}>
                Access tokens
              </Text>
              <View style={styles.row}>
                <Button
                  icon="plus"
                  title="Create token"
                  disabled={busy}
                  action={() => setCreatingToken(true)}
                />
              </View>
            </View>
          ) : (
            <Loading />
          )
        }
      />
      {pairing && (
        <ThemedModal title="Pair device" steady="compact" close={() => setPairing(false)}>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={styles.form}
            keyboardShouldPersistTaps="handled"
          >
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
            {method === "code" && <DeviceApproval api={api} initialCode={code} run={run} />}
          </ScrollView>
        </ThemedModal>
      )}
      {creatingToken && <AccessTokenCreation api={api} close={() => setCreatingToken(false)} />}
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
