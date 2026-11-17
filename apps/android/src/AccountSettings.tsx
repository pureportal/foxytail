import { useState } from "react";
import { View } from "react-native";
import type { Identity } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";
import { Button, Field, useStyles } from "./controls";
import { ProfilePhoto } from "./ProfilePhoto";
import { Text } from "./ThemedText";

const lockDurations = [5, 15, 30, 60] as const;

export function AccountSettings({
  api,
  identity,
  run,
  update,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  update: (changes: { name?: string; unlock_minutes?: number }) => Promise<void>;
}) {
  const styles = useStyles();
  const [name, setName] = useState(identity.profile_name);
  const trimmed = name.trim();
  return (
    <View style={styles.form}>
      {!identity.shared && <ProfilePhoto api={api} name={identity.profile_name} run={run} />}
      <Field label="Name" value={name} maxLength={64} onChangeText={setName} />
      <Text style={styles.muted}>{identity.username}</Text>
      <View style={styles.row}>
        <Button
          primary
          title="Save name"
          disabled={!trimmed || trimmed === identity.profile_name}
          action={() => void run(() => update({ name: trimmed }))}
        />
      </View>
      {identity.adult && (
        <>
          <Text style={styles.label}>Lock protected libraries again after</Text>
          <View style={styles.row}>
            {lockDurations.map((minutes) => (
              <Button
                key={minutes}
                title={`${minutes} min`}
                selected={identity.unlock_minutes === minutes}
                action={() => void run(() => update({ unlock_minutes: minutes }))}
              />
            ))}
          </View>
        </>
      )}
    </View>
  );
}
