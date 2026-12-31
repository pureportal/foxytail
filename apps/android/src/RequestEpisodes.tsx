import { Text } from "./ThemedText";
import { useEffect, useState } from "react";
import { FlatList, Platform, StyleSheet, View } from "react-native";
import { get_request, type Api } from "@foxytail/sdk";
import type { MediaRequest, components } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { useBack } from "./useBack";

type Episode = components["schemas"]["EpisodeProgress"];

export function RequestEpisodes({
  api,
  request,
  close,
  run,
}: {
  api: Api;
  request: MediaRequest;
  close: () => void;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  useBack(close);
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  const [focused, setFocused] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const detail = await get_request(api, { id: request.id });
        if (active) setEpisodes(detail.episodes);
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, request.id, run, attempt]);
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      data={episodes}
      extraData={focused}
      keyExtractor={(episode) => `${episode.season}:${episode.episode}`}
      ListHeaderComponent={
        <View style={styles.form}>
          <View style={styles.row}>
            <Button preferredFocus icon="back" title="Back to requests" action={close} />
          </View>
          <Text accessibilityRole="header" style={styles.heading}>
            {request.title}
          </Text>
          <View style={styles.row}>
            <Button
              icon="refresh"
              title="Refresh episodes"
              disabled={loading}
              action={() => setAttempt((value) => value + 1)}
            />
          </View>
        </View>
      }
      ListEmptyComponent={
        loading ? (
          <Text accessibilityLiveRegion="polite" style={styles.text}>
            Loading episodes…
          </Text>
        ) : undefined
      }
      renderItem={({ item }) => (
        <View
          accessible
          focusable={Platform.isTV}
          accessibilityLabel={`Season ${item.season}, episode ${item.episode}, ${item.available ? "Available" : "Missing"}`}
          onFocus={() => setFocused(`${item.season}:${item.episode}`)}
          onBlur={() => setFocused(null)}
          style={[
            styles.item,
            episodeStyles.row,
            focused === `${item.season}:${item.episode}` && styles.focused,
          ]}
        >
          <Text style={styles.text}>
            Season {item.season}, episode {item.episode}
          </Text>
          <Text style={styles.text}>{item.available ? "Available" : "Missing"}</Text>
        </View>
      )}
    />
  );
}

const episodeStyles = StyleSheet.create({
  row: { borderWidth: 3, borderColor: "transparent" },
});
