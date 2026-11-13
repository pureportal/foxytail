import { Text } from "./ThemedText";
import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, FlatList, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Device } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { DeviceApproval } from "./DeviceApproval";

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
  function revoke(device: Device) {
    if (inFlight.current) return;
    const current = generation.current;
    inFlight.current = true;
    setBusy(true);
    Alert.alert(
      "Revoke device",
      `Sign out ${device.name}?`,
      [
        { text: "Cancel", style: "cancel", onPress: finish },
        {
          text: "Revoke device",
          style: "destructive",
          onPress: () => {
            if (current !== generation.current) return;
            void run(async () => {
              try {
                await api.request(`/api/v1/devices/${encodeURIComponent(device.id)}`, "DELETE");
                if (current === generation.current) await refresh();
              } finally {
                finish();
              }
            });
          },
        },
      ],
      { cancelable: true, onDismiss: finish },
    );
    function finish() {
      if (current !== generation.current) return;
      inFlight.current = false;
      setBusy(false);
    }
  }
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      data={devices}
      keyExtractor={(device) => device.id}
      ListHeaderComponent={
        <View style={styles.form}>
          <DeviceApproval api={api} admin={admin} changed={refresh} />
          <View style={styles.row}>
            <Button title="Refresh devices" disabled={busy} action={() => void run(refresh)} />
          </View>
        </View>
      }
      renderItem={({ item }) => (
        <View style={styles.item}>
          <Text style={styles.text}>{item.name}</Text>
          <Text style={styles.text}>{new Date(item.last_seen).toLocaleString()}</Text>
          {item.current ? (
            <Text style={styles.text}>Current session</Text>
          ) : (
            <View style={styles.row}>
              <Button
                title="Revoke device"
                label={`Revoke ${item.name}`}
                disabled={busy}
                action={() => revoke(item)}
              />
            </View>
          )}
        </View>
      )}
    />
  );
}
