import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { useEffect, useRef, useState } from "react";
import { FlatList, Image, Linking, Modal, Pressable, View, Platform } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import type { Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { providerCredits, message } from "@foxytail/features";
import { Button, IconButton, useStyles } from "./controls";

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
        const rows = await api
          .sessionClient()
          .request<components["schemas"]["Manifest"][]>("/api/v1/metadata/credits");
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
      <Modal visible={open} onRequestClose={close} animationType="none">
        <SafeAreaView style={{ flex: 1, backgroundColor: theme.colors.background, padding: 16 }}>
          <FlatList
            removeClippedSubviews={!Platform.isTV}
            data={credits}
            keyExtractor={(credit) => credit.provider}
            initialNumToRender={4}
            ListHeaderComponent={
              <View style={styles.form}>
                <Text accessibilityRole="header" style={styles.heading}>
                  Credits
                </Text>
                <Button title="Close credits" action={close} />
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
              </View>
            }
            renderItem={({ item: credit }) => {
              const provider = providerCredits[credit.provider];
              return (
                <View style={styles.item}>
                  {credit.provider === "tmdb" ? (
                    <Pressable
                      accessibilityRole="link"
                      accessibilityLabel="TMDB"
                      style={{ minHeight: 48, justifyContent: "center" }}
                      onPress={() =>
                        void run(async () => {
                          await Linking.openURL(provider.url);
                        })
                      }
                    >
                      <Image
                        source={require("./assets/tmdb.png")}
                        style={{ width: 128, height: 17 }}
                        resizeMode="contain"
                        accessibilityLabel="TMDB"
                      />
                    </Pressable>
                  ) : (
                    <Button
                      title={provider.name}
                      action={() =>
                        void run(async () => {
                          await Linking.openURL(provider.url);
                        })
                      }
                    />
                  )}
                  {credit.attribution !== provider.name && (
                    <Text style={styles.text}>{credit.attribution}</Text>
                  )}
                  <Button
                    title={`${provider.name} terms`}
                    action={() =>
                      void run(async () => {
                        await Linking.openURL(provider.terms);
                      })
                    }
                  />
                </View>
              );
            }}
          />
        </SafeAreaView>
      </Modal>
    </>
  );
}
