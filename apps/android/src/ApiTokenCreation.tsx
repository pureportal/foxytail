import { useState } from "react";
import { View } from "react-native";
import { auth_create_api_token, type Api } from "@foxytail/sdk";
import { message } from "@foxytail/features";
import { Button, Field, useStyles } from "./controls";
import Media from "./specs/NativeMedia";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

export function ApiTokenCreation({
  api,
  created,
  close,
}: {
  api: Api;
  created: () => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const [name, setName] = useState("");
  const [token, setToken] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function create() {
    setSaving(true);
    setError("");
    try {
      const result = await auth_create_api_token(api, { name: name.trim() });
      setToken(result.token);
      await created();
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <ThemedModal title="Create API token" close={close} closeDisabled={saving}>
      <View style={styles.form}>
        {token ? (
          <>
            <Field label="Token" value={token} editable={false} selectTextOnFocus />
            <Text style={styles.text}>Copy it now. It is not shown again.</Text>
            <View style={styles.row}>
              <Button
                primary
                title={copied ? "Token copied" : "Copy token"}
                action={() =>
                  void Media.copyText(token).then(
                    () => setCopied(true),
                    (failure: unknown) => setError(message(failure)),
                  )
                }
              />
            </View>
          </>
        ) : (
          <>
            <Field
              label="Name"
              value={name}
              maxLength={64}
              editable={!saving}
              onChangeText={setName}
              onSubmitEditing={() => name.trim() && void create()}
            />
            <View style={styles.row}>
              <Button
                primary
                title="Create"
                busy={saving}
                disabled={!name.trim()}
                action={() => void create()}
              />
            </View>
          </>
        )}
        {error !== "" && (
          <Text accessibilityRole="alert" style={styles.error}>
            {error}
          </Text>
        )}
      </View>
    </ThemedModal>
  );
}
