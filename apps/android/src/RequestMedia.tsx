import { Text } from "./ThemedText";
import { useEffect, useRef, useState } from "react";
import { FlatList, View } from "react-native";
import { requests_detail, type Api } from "@foxytail/sdk";
import type { Item, MediaRequest } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { useBack } from "./useBack";

export function RequestMedia({
  api,
  request,
  close,
  play,
  run,
}: {
  api: Api;
  request: MediaRequest;
  close: () => void;
  play: (item: Item) => Promise<void>;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const styles = useStyles();
  useBack(close);
  const [items, setItems] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const generation = useRef(0);
  useEffect(() => {
    const current = ++generation.current;
    setLoading(true);
    void run(async () => {
      try {
        const detail = await requests_detail(api, { id: request.id });
        if (current === generation.current) setItems(detail.items);
      } finally {
        if (current === generation.current) setLoading(false);
      }
    });
    return () => {
      generation.current++;
    };
  }, [api, request.id, run, attempt]);
  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      ListHeaderComponent={
        <View style={styles.form}>
          <Button title="Back to requests" action={close} />
          <Text accessibilityRole="header" style={styles.heading}>
            {request.title}
          </Text>
          <Button
            title="Refresh media"
            disabled={loading}
            action={() => setAttempt((value) => value + 1)}
          />
          {loading && (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Loading media...
            </Text>
          )}
        </View>
      }
      renderItem={({ item }) => (
        <View style={styles.item}>
          <Text style={styles.text}>{item.title}</Text>
          <Button title="Play media" action={() => void run(() => play(item))} />
        </View>
      )}
      ListEmptyComponent={!loading ? <Text style={styles.text}>No media.</Text> : undefined}
    />
  );
}
