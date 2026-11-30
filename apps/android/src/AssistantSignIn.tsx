import { useEffect, useState } from "react";
import { Image, Linking, Platform, View } from "react-native";
import { ai_connect, ai_sign_in_code, type Api } from "@foxytail/sdk";
import {
  assistantSignInLabel,
  type AssistantConnection,
  type AssistantProvider,
} from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { Button, Field, useStyles } from "./controls";
import { Text } from "./ThemedText";

type Run = (work: () => Promise<void>) => Promise<void>;

export function SignInStep({
  api,
  run,
  refresh,
  connection,
}: {
  api: Api;
  run: Run;
  refresh: () => Promise<void>;
  connection: AssistantConnection;
}) {
  const styles = useStyles();
  const [qr, setQr] = useState("");
  const [code, setCode] = useState("");
  const step = connection.sign_in;
  const url = step?.url;
  useEffect(() => {
    if (!Platform.isTV || !url) return;
    let active = true;
    setQr("");
    void run(async () => {
      const encoded = await Media.connectionQrCode(url);
      if (active) setQr(encoded);
    });
    return () => {
      active = false;
    };
  }, [url, run]);
  if (!step || step.phase !== "waiting" || !url)
    return <Text style={styles.muted}>{assistantSignInLabel(connection)}</Text>;
  const redirect = connection.provider === "openrouter";
  return (
    <View style={styles.form}>
      <View style={[styles.row, { gap: 16 }]}>
        {qr !== "" && (
          <Image
            source={{ uri: qr }}
            style={{ width: 160, height: 160 }}
            resizeMode="contain"
            accessible={false}
          />
        )}
        <View style={{ flex: 1, minWidth: 220, gap: 6 }}>
          {step.code && (
            <Text
              selectable={!Platform.isTV}
              accessibilityLabel="Sign-in code"
              style={[styles.heading, { fontSize: 32, letterSpacing: 3, marginVertical: 0 }]}
            >
              {step.code}
            </Text>
          )}
          {Platform.isTV && (
            <Text selectable={false} style={styles.muted}>
              {url}
            </Text>
          )}
        </View>
      </View>
      {!Platform.isTV && (
        <Button
          title={redirect ? "Continue to OpenRouter" : "Open sign-in page"}
          primary
          action={() =>
            void run(async () => {
              if (step.code) await Media.copyText(step.code);
              await Linking.openURL(url);
            })
          }
        />
      )}
      {!step.code && !redirect && (
        <>
          <Field
            label="Code"
            value={code}
            onChangeText={setCode}
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={2048}
          />
          <Button
            title="Continue"
            disabled={!code.trim()}
            action={() =>
              void run(async () => {
                await ai_sign_in_code(api, { id: connection.id }, { code });
                setCode("");
                await refresh();
              })
            }
          />
        </>
      )}
      {step.code_rejected && (
        <Text style={styles.error}>
          Code not accepted. Copy the newest code from the sign-in page.
        </Text>
      )}
      <Text style={styles.muted}>{assistantSignInLabel(connection)}</Text>
    </View>
  );
}

export function ApiKeyForm({
  api,
  run,
  provider,
  connected,
}: {
  api: Api;
  run: Run;
  provider: AssistantProvider;
  connected: () => Promise<void>;
}) {
  const styles = useStyles();
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.form}>
      <Field
        label="API key"
        value={key}
        onChangeText={setKey}
        secureTextEntry
        autoCapitalize="none"
        autoCorrect={false}
        maxLength={512}
      />
      <View style={[styles.row, { gap: 8 }]}>
        <Button
          title="Connect"
          primary
          busy={busy}
          disabled={!key.trim()}
          action={() => {
            setBusy(true);
            void run(async () => {
              try {
                await ai_connect(api, { provider: provider.provider, api_key: key });
                await connected();
              } finally {
                setBusy(false);
              }
            });
          }}
        />
        {provider.key_page && !Platform.isTV && (
          <Button
            title="Get an API key"
            action={() => void run(() => Linking.openURL(provider.key_page!))}
          />
        )}
      </View>
      {provider.key_page && Platform.isTV && <Text style={styles.muted}>{provider.key_page}</Text>}
    </View>
  );
}
