import { Text } from "./ThemedText";
import { useEffect, useState } from "react";
import { FlatList, Image, Linking, Pressable, View, Platform } from "react-native";
import { allPages, list_metadata_credits, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";
import { providerCredits, message } from "@foxytail/features";
import { ActionRow, Button, Loading, useStyles } from "./controls";
import { ErrorNotice } from "./Notices";
import { usePalette } from "./palette";
import { ThemedModal } from "./ThemedModal";

export function Credits({ api, close }: { api: Api; close: () => void }) {
  const styles = useStyles();
  const [credits, setCredits] = useState<components["schemas"]["Manifest"][] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let current = true;
    const client = api.sessionClient();
    allPages((query) => list_metadata_credits(client, query)).then(
      (rows) => {
        if (current) setCredits(rows.filter((row) => providerCredits[row.provider]));
      },
      (failure) => {
        if (current) setError(message(failure));
      },
    );
    return () => {
      current = false;
    };
  }, [api]);
  const visit = (url: string) => {
    setError("");
    Linking.openURL(url).catch((failure) => setError(message(failure)));
  };
  return (
    <ThemedModal title="Credits" steady="compact" close={close}>
      {error !== "" && <ErrorNotice message={error} dismiss={() => setError("")} />}
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        style={{ flex: 1 }}
        data={credits ?? []}
        keyExtractor={(credit) => credit.provider}
        initialNumToRender={4}
        ListEmptyComponent={
          credits === null && error === "" ? <Loading label="Loading credits" /> : undefined
        }
        renderItem={({ item: credit, index }) => {
          const provider = providerCredits[credit.provider];
          return (
            <View style={styles.item}>
              {credit.provider === "tmdb" ? (
                <CreditLogo preferredFocus={index === 0} open={() => visit(provider.url)} />
              ) : (
                <Button
                  preferredFocus={index === 0}
                  title={provider.name}
                  action={() => visit(provider.url)}
                />
              )}
              {credit.attribution !== provider.name && (
                <Text style={styles.text}>{credit.attribution}</Text>
              )}
              <ActionRow>
                <Button title={`${provider.name} terms`} action={() => visit(provider.terms)} />
              </ActionRow>
            </View>
          );
        }}
      />
    </ThemedModal>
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
