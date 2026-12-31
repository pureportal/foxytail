import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  ambientController,
  message,
  type AmbientController,
  type WledDevice,
} from "@foxytail/features";
import { Button, Field, Loading, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { ThemedModal } from "../../ThemedModal";
import { discoverWled, inspectWled } from "./ambientBridge";

export function AddStrip({
  existing,
  add,
  close,
}: {
  existing: readonly string[];
  add: (controller: AmbientController) => void;
  close: () => void;
}) {
  const styles = useStyles();
  const [devices, setDevices] = useState<WledDevice[] | null>(null);
  const [host, setHost] = useState("");
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState(" ");
  const search = useCallback(async () => {
    setDevices(null);
    setError(" ");
    try {
      setDevices(await discoverWled());
    } catch (failure) {
      setDevices([]);
      setError(message(failure));
    }
  }, []);
  useEffect(() => void search(), [search]);
  const connect = async (address: string) => {
    setConnecting(address);
    setError(" ");
    try {
      add(ambientController(address, await inspectWled(address)));
    } catch (failure) {
      setError(message(failure));
      setConnecting(null);
    }
  };
  const manual = host.trim();
  const found = devices?.filter((device) => !existing.includes(device.host)) ?? [];
  return (
    <ThemedModal title="Add LED strip" close={close}>
      <View style={styles.form}>
        <ScrollView
          style={{ flexGrow: 0, height: 112 }}
          contentContainerStyle={{ flexGrow: 1, justifyContent: "center", gap: 8, padding: 4 }}
        >
          {devices === null ? (
            <Loading label="Searching" />
          ) : found.length ? (
            found.map((device, index) => (
              <Button
                key={device.host}
                title={`${device.name} · ${device.host}`}
                icon="lightbulb"
                preferredFocus={index === 0}
                busy={connecting === device.host}
                disabled={connecting !== null}
                action={() => void connect(device.host)}
              />
            ))
          ) : (
            <>
              <Text style={[styles.muted, { textAlign: "center" }]}>No WLED strips found</Text>
              <View style={[styles.row, { justifyContent: "center" }]}>
                <Button
                  title="Search again"
                  icon="refresh"
                  preferredFocus
                  action={() => void search()}
                />
              </View>
            </>
          )}
        </ScrollView>
        <Field
          label="IP address"
          value={host}
          onChangeText={setHost}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={() => manual && void connect(manual)}
        />
        <Text accessibilityLiveRegion="polite" numberOfLines={1} style={styles.error}>
          {error}
        </Text>
        <View style={styles.row}>
          <Button
            title="Add"
            primary
            disabled={!manual || connecting !== null}
            busy={connecting === manual}
            action={() => void connect(manual)}
          />
        </View>
      </View>
    </ThemedModal>
  );
}
