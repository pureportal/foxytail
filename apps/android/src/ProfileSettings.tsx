import { Text } from "./ThemedText";
import { useCallback, useEffect, useRef, useState } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Identity, Profile } from "@foxytail/contracts";
import { Button, Check, Field, useStyles } from "./controls";
import { Choice } from "./Choice";

export function ProfileSettings({
  api,
  identity,
  run,
  activate,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  activate: (id: string) => Promise<void>;
}) {
  const styles = useStyles();
  const generation = useRef(0);
  const reading = useRef(0);
  const inFlight = useRef(false);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [name, setName] = useState("");
  const [adult, setAdult] = useState(false);
  const [operation, setOperation] = useState<"create" | "refresh" | "switch" | null>(null);
  const [loading, setLoading] = useState(false);
  const busy = operation !== null || loading;
  const refresh = useCallback(async () => {
    const current = generation.current;
    const read = ++reading.current;
    setLoading(true);
    try {
      const profiles = await api.request<Profile[]>("/api/v1/profiles");
      if (current === generation.current && read === reading.current) setProfiles(profiles);
    } finally {
      if (current === generation.current && read === reading.current) setLoading(false);
    }
  }, [api]);
  useEffect(() => {
    void run(refresh);
    return () => {
      generation.current++;
    };
  }, [refresh, run]);
  function perform(action: "create" | "refresh" | "switch", work: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setOperation(action);
    const current = generation.current;
    void run(async () => {
      try {
        await work();
      } finally {
        if (current === generation.current) {
          inFlight.current = false;
          setOperation(null);
        }
      }
    });
  }
  return (
    <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
      <Choice
        label="Profile"
        value={identity.profile_id}
        disabled={busy}
        options={profiles.map((profile) => ({ id: profile.id, label: profile.name }))}
        change={(id) => {
          if (id !== identity.profile_id) perform("switch", () => activate(id));
        }}
      />
      {identity.admin && (
        <View style={styles.item}>
          <Field
            label="Profile name"
            value={name}
            onChangeText={setName}
            maxLength={64}
            editable={!busy}
          />
          {identity.adult && (
            <Check label="Adult profile" value={adult} change={setAdult} disabled={busy} />
          )}
          <Button
            title={operation === "create" ? "Creating profile…" : "Create profile"}
            disabled={busy || !name.trim()}
            action={() =>
              perform("create", async () => {
                const current = generation.current;
                await api.request("/api/v1/profiles", "POST", {
                  name: name.trim(),
                  adult: identity.adult && adult,
                });
                if (current !== generation.current) return;
                setName("");
                setAdult(false);
                await refresh();
              })
            }
          />
        </View>
      )}
      {loading && !profiles.length && (
        <Text accessibilityRole="progressbar" style={styles.text}>
          Loading profiles…
        </Text>
      )}
      <Button
        title={operation === "refresh" ? "Refreshing profiles…" : "Refresh profiles"}
        disabled={busy}
        action={() => perform("refresh", refresh)}
      />
    </ScrollView>
  );
}
