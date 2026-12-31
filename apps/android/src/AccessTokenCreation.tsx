import { useState } from "react";
import { View } from "react-native";
import { create_access_token, type Api } from "@foxytail/sdk";
import { message } from "@foxytail/features";
import { Button, Chip, ChipRow, Field, useStyles } from "./controls";
import Media from "./specs/NativeMedia";
import { ErrorNotice } from "./Notices";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";

type GrantableScope = "mcp:write" | "mcp:execute";

const GRANTABLE: { scope: GrantableScope; title: string }[] = [
  { scope: "mcp:write", title: "Create and change data" },
  { scope: "mcp:execute", title: "Send messages, spend money and share data" },
];

const copyLabels = ["Copy token", "Token copied"];

const EXPIRY = [
  { days: 30, title: "30 days" },
  { days: 90, title: "90 days" },
  { days: 365, title: "1 year" },
];

function expiryAfter(days: number) {
  const today = new Date();
  return new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + days),
  ).toISOString();
}

export function AccessTokenCreation({ api, close }: { api: Api; close: () => void }) {
  const styles = useStyles();
  const [name, setName] = useState("");
  const [scopes, setScopes] = useState<GrantableScope[]>([]);
  const [days, setDays] = useState(90);
  const [token, setToken] = useState<string>();
  const [copied, setCopied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const toggle = (scope: GrantableScope) =>
    setScopes((current) =>
      current.includes(scope) ? current.filter((entry) => entry !== scope) : [...current, scope],
    );
  async function create() {
    setSaving(true);
    setError("");
    try {
      const created = await create_access_token(api, {
        name: name.trim(),
        scopes: [
          "mcp:read",
          ...GRANTABLE.map((entry) => entry.scope).filter((scope) => scopes.includes(scope)),
        ],
        expiresAt: expiryAfter(days),
      });
      setToken(created.token);
    } catch (failure) {
      setError(message(failure));
    } finally {
      setSaving(false);
    }
  }
  return (
    <ThemedModal title="Create access token" close={close} closeDisabled={saving}>
      <View style={styles.form}>
        {token ? (
          <>
            <Field label="Token" value={token} editable={false} selectTextOnFocus />
            <Text style={styles.text}>Copy it now. It won't be shown again.</Text>
            <View style={styles.row}>
              <Button
                primary
                title={copied ? "Token copied" : "Copy token"}
                alternatives={copyLabels}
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
              maxLength={100}
              editable={!saving}
              onChangeText={setName}
            />
            <Text style={styles.label}>Access</Text>
            <ChipRow>
              <Chip title="Read data" selected disabled action={() => undefined} />
              {GRANTABLE.map((entry) => (
                <Chip
                  key={entry.scope}
                  title={entry.title}
                  selected={scopes.includes(entry.scope)}
                  disabled={saving}
                  action={() => toggle(entry.scope)}
                />
              ))}
            </ChipRow>
            <Text style={styles.label}>Expires</Text>
            <ChipRow>
              {EXPIRY.map((entry) => (
                <Chip
                  key={entry.days}
                  title={entry.title}
                  selected={days === entry.days}
                  disabled={saving}
                  action={() => setDays(entry.days)}
                />
              ))}
            </ChipRow>
            <View style={styles.row}>
              <Button
                primary
                title="Create token"
                busy={saving}
                disabled={!name.trim()}
                action={() => void create()}
              />
            </View>
          </>
        )}
        {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
      </View>
    </ThemedModal>
  );
}
