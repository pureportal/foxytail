import { useState } from "react";
import { Linking, Platform, View } from "react-native";
import { mimoriiEnrollmentUrl, type MimoriiPolicy } from "@foxytail/features";
import type { components } from "@foxytail/contracts";
import { Button, Field, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { MimoriiMetrics } from "./MimoriiMetrics";

type ConnectionStatus = components["schemas"]["ConnectionStatus"];

export function MimoriiEnrollment({
  status,
  baseUrl,
  setBaseUrl,
  policy,
  setPolicy,
  busy,
  connect,
  run,
}: {
  status: ConnectionStatus;
  baseUrl: string;
  setBaseUrl: (baseUrl: string) => void;
  policy: MimoriiPolicy;
  setPolicy: (policy: MimoriiPolicy) => void;
  busy: boolean;
  connect: (code: string) => Promise<boolean>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const [editingUrl, setEditingUrl] = useState(false);
  const [code, setCode] = useState("");
  const enrollmentUrl = mimoriiEnrollmentUrl(baseUrl);
  return (
    <View style={styles.form}>
      <View style={styles.row}>
        <Button
          title="Server URL"
          icon="chevronRight"
          selected={editingUrl}
          action={() => setEditingUrl(!editingUrl)}
        />
      </View>
      {editingUrl && (
        <Field
          label="Mimorii URL"
          value={baseUrl}
          onChangeText={setBaseUrl}
          editable={!busy}
          keyboardType="url"
          autoCapitalize="none"
          autoCorrect={false}
          maxLength={2048}
        />
      )}
      {Platform.isTV ? (
        <Text style={styles.muted}>{enrollmentUrl}</Text>
      ) : (
        <View style={styles.row}>
          <Button
            title="Get enrollment code"
            disabled={!enrollmentUrl}
            action={() => {
              if (enrollmentUrl) void run(() => Linking.openURL(enrollmentUrl));
            }}
          />
        </View>
      )}
      <Field
        label="Enrollment code"
        value={code}
        onChangeText={setCode}
        editable={!busy}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
      />
      <MimoriiMetrics
        policy={policy}
        available={status.availableMetrics}
        disabled={busy}
        change={setPolicy}
      />
      <View style={styles.row}>
        <Button
          primary
          title="Connect Mimorii"
          busy={busy}
          disabled={!code.trim() || !enrollmentUrl}
          action={() =>
            void connect(code).then((connected) => {
              if (connected) setCode("");
            })
          }
        />
      </View>
    </View>
  );
}
