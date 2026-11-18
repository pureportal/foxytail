import { useEffect, useState } from "react";
import { ActivityIndicator, View } from "react-native";
import { ambientController, type AmbientController, type WledDevice } from "@foxytail/features";
import { Button, Field, useStyles } from "../../controls";
import { Text } from "../../ThemedText";
import { ThemedModal } from "../../ThemedModal";
import { usePalette } from "../../palette";
import { discoverWled, inspectWled } from "./ambientBridge";

export function AddController({
  existing,
  add,
  close,
}: {
  existing: readonly string[];
  add: (controller: AmbientController) => void;
  close: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [devices, setDevices] = useState<WledDevice[] | null>(null);
  const [host, setHost] = useState("");
  const [connecting, setConnecting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    discoverWled().then(
      (found) => live && setDevices(found),
      () => live && setDevices([]),
    );
    return () => {
      live = false;
    };
  }, []);
  const manual = host.trim();
  const connect = async (target: string) => {
    setConnecting(target);
    setError(null);
    try {
      add(ambientController(target, await inspectWled(target)));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setConnecting(null);
    }
  };
  const available = devices?.filter((device) => !existing.includes(device.host)) ?? [];
  return (
    <ThemedModal title="Add controller" close={close}>
      <View style={styles.form}>
        {devices === null ? (
          <ActivityIndicator color={palette.accent} />
        ) : (
          available.map((device, index) => (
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
        )}
        <Field
          label="Address"
          value={host}
          onChangeText={setHost}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="url"
          onSubmitEditing={() => manual && void connect(manual)}
        />
        {error && <Text style={styles.error}>{error}</Text>}
        <View style={styles.row}>
          <Button
            title="Add"
            primary
            disabled={!manual || existing.includes(manual) || connecting !== null}
            busy={connecting === manual}
            action={() => void connect(manual)}
          />
        </View>
      </View>
    </ThemedModal>
  );
}
