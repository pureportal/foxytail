import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useEffect, useRef, useState } from "react";
import { FlatList, Image, Linking, Pressable, View, Platform } from "react-native";
import { allPages, list_metadata_credits, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { providerCredits, message } from "@foxytail/features";
import { ActionRow, Button, IconButton, useStyles } from "./controls";
import { usePalette } from "./palette";
import { ThemedModal } from "./ThemedModal";

export function Credits({
  api,
  run: report,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [credits, setCredits] = useState<components["schemas"]["Manifest"][]>([]);
  const [error, setError] = useState("");
  const generation = useRef(0);
  const run = (work: () => Promise<void>) => {
    const current = generation.current;
    return report(async () => {
      setError("");
      try {
        await work();
      } catch (error) {
        if (current === generation.current) setError(message(error));
      }
    });
  };
  useEffect(
    () => () => {
      generation.current++;
    },
    [api],
  );
  function close() {
    generation.current++;
    setOpen(false);
    setLoading(false);
    setCredits([]);
    setError("");
  }
  function show() {
    const current = ++generation.current;
    setOpen(true);
    setLoading(true);
    setCredits([]);
    void run(async () => {
      try {
        const client = api.sessionClient();
        const rows = await allPages((query) => list_metadata_credits(client, query));
        if (current === generation.current)
          setCredits(rows.filter((row) => providerCredits[row.provider]));
      } finally {
        if (current === generation.current) setLoading(false);
      }
    });
  }
  return (
    <>
      <IconButton icon="info" label="Credits" action={show} />
      {open && (
        <ThemedModal title="Credits" close={close}>
          {loading && <Text style={styles.text}>Loading credits…</Text>}
          {!!error && (
            <Text
              accessibilityRole="alert"
              accessibilityLiveRegion="polite"
              style={[styles.text, { color: theme.colors.danger }]}
            >
              {error}
            </Text>
          )}
          <FlatList
            removeClippedSubviews={!Platform.isTV}
            style={{ flexGrow: 0 }}
            data={credits}
            keyExtractor={(credit) => credit.provider}
            initialNumToRender={4}
            renderItem={({ item: credit, index }) => {
              const provider = providerCredits[credit.provider];
              const visit = () =>
                void run(async () => {
                  await Linking.openURL(provider.url);
                });
              return (
                <View style={styles.item}>
                  {credit.provider === "tmdb" ? (
                    <CreditLogo preferredFocus={index === 0} open={visit} />
                  ) : (
                    <Button preferredFocus={index === 0} title={provider.name} action={visit} />
                  )}
                  {credit.attribution !== provider.name && (
                    <Text style={styles.text}>{credit.attribution}</Text>
                  )}
                  <ActionRow>
                    <Button
                      title={`${provider.name} terms`}
                      action={() =>
                        void run(async () => {
                          await Linking.openURL(provider.terms);
                        })
                      }
                    />
                  </ActionRow>
                </View>
              );
            }}
          />
        </ThemedModal>
      )}
    </>
  );
}

function CreditLogo({ preferredFocus, open }: { preferredFocus: boolean; open: () => void }) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="TMDB"
      hasTVPreferredFocus={Platform.isTV && preferredFocus}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={open}
      style={{
        alignSelf: "flex-start",
        minHeight: 48,
        justifyContent: "center",
        paddingHorizontal: 8,
        borderRadius: 8,
        backgroundColor: focused ? palette.surfaceHover : "transparent",
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
      }}
    >
      <Image
        source={require("./assets/tmdb.png")}
        style={{ width: 128, height: 17 }}
        resizeMode="contain"
        accessibilityLabel="TMDB"
      />
    </Pressable>
  );
}
