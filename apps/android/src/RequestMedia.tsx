import { Text } from "./ThemedText";
import { useEffect, useRef, useState } from "react";
import { FlatList, View, Platform } from "react-native";
import { isVideoKind, itemTitles, type TitleTarget } from "@foxytail/features";
import { requests_detail, type Api } from "@foxytail/sdk";
import type { Item, MediaRequest } from "@foxytail/contracts";
import { Button, useStyles } from "./controls";
import { useBack } from "./useBack";

export function RequestMedia({
  api,
  request,
  close,
  play,
  openTitle,
  run,
}: {
  api: Api;
  request: MediaRequest;
  close: () => void;
  play: (item: Item) => Promise<void>;
  openTitle: (target: TitleTarget) => void;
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
  const rows = isVideoKind(request.kind)
    ? items.map((item) => ({
        key: item.id,
        title: item.title,
        label: "Play media",
        action: () => void run(() => play(item)),
      }))
    : itemTitles(items).map(({ target, title }) => ({
        key: `${target.type}:${target.id}`,
        title,
        label: "Open",
        action: () => openTitle(target),
      }));
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      data={rows}
      keyExtractor={(row) => row.key}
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
              title="Refresh media"
              disabled={loading}
              action={() => setAttempt((value) => value + 1)}
            />
          </View>
          {loading && (
            <Text accessibilityLiveRegion="polite" style={styles.text}>
              Loading media...
            </Text>
          )}
        </View>
      }
      renderItem={({ item: row }) => (
        <View style={styles.item}>
          <Text style={styles.text}>{row.title}</Text>
          <Button title={row.label} action={row.action} />
        </View>
      )}
      ListEmptyComponent={!loading ? <Text style={styles.text}>No media.</Text> : undefined}
    />
  );
}
