import { useEffect, useState } from "react";
import { Alert, Linking, Platform, ScrollView, View } from "react-native";
import { youtube_configure, youtube_remove_setup, youtube_setup, type Api } from "@foxytail/sdk";
import type { YoutubeSetup } from "@foxytail/contracts";
import { youtubeConsoleLinks } from "@foxytail/features";
import { Button, Field, listEndPadding, useStyles } from "../controls";
import { Text } from "../ThemedText";

type Run = (work: () => Promise<void>) => Promise<void>;

const steps = [
  {
    link: youtubeConsoleLinks.api,
    title: "Enable the YouTube Data API v3",
    text: "Enable the YouTube Data API v3 in a Google Cloud project.",
  },
  {
    link: youtubeConsoleLinks.audience,
    title: "Set the audience",
    text: "Set the audience to External and publish the app so sign-ins do not expire after 7 days.",
  },
  {
    link: youtubeConsoleLinks.client,
    title: "Create an OAuth client",
    text: "Create an OAuth client of type “TVs and Limited Input devices”.",
  },
];

function SetupSteps({ run }: { run: Run }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 10 }}>
      {steps.map((step, index) => (
        <View key={step.link} style={{ gap: 2 }}>
          <Text style={styles.text}>{`${index + 1}. ${step.text}`}</Text>
          {Platform.isTV ? (
            <Text style={styles.muted}>{step.link}</Text>
          ) : (
            <View style={styles.row}>
              <Button
                title="Open"
                label={step.title}
                action={() => void run(() => Linking.openURL(step.link))}
              />
            </View>
          )}
        </View>
      ))}
    </View>
  );
}

function CredentialsForm({
  api,
  run,
  saved,
}: {
  api: Api;
  run: Run;
  saved: (setup: YoutubeSetup) => void;
}) {
  const styles = useStyles();
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <View style={styles.form}>
      <Field
        label="Client ID"
        value={clientId}
        onChangeText={setClientId}
        maxLength={200}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
        placeholder="1234567890-abc.apps.googleusercontent.com"
      />
      <Field
        label="Client secret"
        value={clientSecret}
        onChangeText={setClientSecret}
        secureTextEntry
        maxLength={256}
        autoCapitalize="none"
        autoCorrect={false}
        autoComplete="off"
      />
      <View style={styles.row}>
        <Button
          primary
          title="Connect"
          busy={busy}
          disabled={!clientId.trim() || !clientSecret.trim()}
          action={() => {
            setBusy(true);
            void run(async () => {
              try {
                saved(
                  await youtube_configure(api, {
                    client_id: clientId,
                    client_secret: clientSecret,
                  }),
                );
              } finally {
                setBusy(false);
              }
            });
          }}
        />
      </View>
    </View>
  );
}

export function YoutubeSettings({ api, run }: { api: Api; run: Run }) {
  const styles = useStyles();
  const [setup, setSetup] = useState<YoutubeSetup | null>(null);
  const [replacing, setReplacing] = useState(false);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const current = await youtube_setup(api);
      if (active) setSetup(current);
    });
    return () => {
      active = false;
    };
  }, [api, run]);
  if (!setup) return null;
  const remove = () =>
    Alert.alert(
      "Remove YouTube",
      "Everyone is signed out of YouTube.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Remove",
          style: "destructive",
          onPress: () =>
            void run(async () => {
              await youtube_remove_setup(api);
              setSetup(await youtube_setup(api));
            }),
        },
      ],
      { cancelable: true },
    );
  return (
    <ScrollView
      contentContainerStyle={[styles.form, { paddingBottom: listEndPadding }]}
      keyboardShouldPersistTaps="handled"
    >
      {setup.configured && !replacing ? (
        <>
          <Text style={styles.muted}>{setup.client_id}</Text>
          <View style={styles.row}>
            <Button title="Replace credentials" action={() => setReplacing(true)} />
            <Button title="Remove" action={remove} />
          </View>
        </>
      ) : (
        <>
          <SetupSteps run={run} />
          <CredentialsForm
            api={api}
            run={run}
            saved={(next) => {
              setSetup(next);
              setReplacing(false);
            }}
          />
          {replacing && (
            <View style={styles.row}>
              <Button title="Cancel" action={() => setReplacing(false)} />
            </View>
          )}
        </>
      )}
    </ScrollView>
  );
}
