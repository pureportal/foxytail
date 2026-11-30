import { useState } from "react";
import { Platform, Pressable, ScrollView, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { ai_connect, type Api } from "@foxytail/sdk";
import {
  assistantConnectOptions,
  assistantConnectionError,
  assistantProviderNames,
  message,
  type AssistantConnection,
  type AssistantOverview,
  type AssistantProvider,
} from "@foxytail/features";
import { ApiKeyForm, SignInStep } from "./AssistantSignIn";
import { Button, useStyles } from "./controls";
import { Icon } from "./Icon";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

type Run = (work: () => Promise<void>) => Promise<void>;

function ProviderOption({
  provider,
  first,
  choose,
}: {
  provider: AssistantProvider;
  first: boolean;
  choose: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const name = assistantProviderNames[provider.provider];
  const method = provider.access === "api_key" ? "API key" : "Sign in";
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={name}
      hasTVPreferredFocus={Platform.isTV && first}
      onPress={choose}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 60,
        paddingHorizontal: 14,
        paddingVertical: 8,
        borderRadius: themeMetrics(theme).radius,
        borderWidth: 1,
        borderColor: palette.hairline,
        backgroundColor: focused || pressed ? palette.surfaceHover : "transparent",
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineOffset: -2,
      })}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[textStyles.label, { color: palette.text }]}>{name}</Text>
        <Text style={{ color: palette.muted }}>
          {provider.account} · {method}
          {provider.web_search && " · Web search"}
        </Text>
      </View>
      <Icon name="chevronRight" size={16} color={palette.muted} />
    </Pressable>
  );
}

export function AssistantConnect({
  api,
  run,
  overview,
  resume,
  refresh,
  close,
}: {
  api: Api;
  run: Run;
  overview: AssistantOverview;
  resume: AssistantConnection | null;
  refresh: () => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const [chosen, setChosen] = useState<AssistantProvider | null>(
    () => overview.providers.find((provider) => provider.provider === resume?.provider) ?? null,
  );
  const [connectionId, setConnectionId] = useState<string | null>(resume?.id ?? null);
  const [error, setError] = useState("");
  const connection = overview.connections.find((entry) => entry.id === connectionId);
  const start = (provider: AssistantProvider) => {
    setChosen(provider);
    setError("");
    if (provider.access === "api_key") return;
    ai_connect(api, { provider: provider.provider }).then(
      async (started) => {
        setConnectionId(started.id);
        await refresh();
      },
      (failure: unknown) => setError(message(failure)),
    );
  };
  return (
    <ThemedModal
      title={chosen ? assistantProviderNames[chosen.provider] : "Connect AI"}
      close={close}
    >
      <ScrollView contentContainerStyle={styles.form} keyboardShouldPersistTaps="handled">
        {!chosen &&
          assistantConnectOptions(overview).map((provider, index) => (
            <ProviderOption
              key={provider.provider}
              provider={provider}
              first={index === 0}
              choose={() => start(provider)}
            />
          ))}
        {chosen?.access === "api_key" && (
          <ApiKeyForm
            api={api}
            run={run}
            provider={chosen}
            connected={async () => {
              await refresh();
              close();
            }}
          />
        )}
        {chosen && chosen.access !== "api_key" && !connection && !error && (
          <Text accessibilityRole="progressbar" style={styles.muted}>
            Preparing…
          </Text>
        )}
        {connection?.state === "signing_in" && (
          <SignInStep api={api} run={run} refresh={refresh} connection={connection} />
        )}
        {connection?.state === "ready" && (
          <>
            <Text style={styles.text}>Connected</Text>
            <View style={styles.row}>
              <Button primary preferredFocus title="Done" action={close} />
            </View>
          </>
        )}
        {(connection?.state === "failed" || error !== "") && chosen && (
          <>
            <Text accessibilityRole="alert" style={styles.error}>
              {error || (connection && assistantConnectionError(connection))}
            </Text>
            <View style={styles.row}>
              <Button primary title="Try again" action={() => start(chosen)} />
            </View>
          </>
        )}
      </ScrollView>
    </ThemedModal>
  );
}
