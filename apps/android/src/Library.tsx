import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { Catalog } from "@foxytail/features";
import { IconButton, SearchField, useStyles } from "./controls";
import { MediaPoster, usePosterColumns, type PosterAction } from "./MediaPoster";
import { ArtworkDialog } from "./ArtworkEditor";
import { ContinueWatching } from "./ContinueWatching";
import { Text } from "./ThemedText";

function itemMeta(item: Item) {
  const year = typeof item.metadata.year === "number" ? item.metadata.year : null;
  const genre = Array.isArray(item.metadata.genres)
    ? item.metadata.genres.find((value): value is string => typeof value === "string")
    : undefined;
  return [year, genre].filter(Boolean).join(" · ") || undefined;
}

export function Library({
  api,
  admin,
  query,
  onQuery,
  run,
  play,
  playSeries,
}: {
  api: Api;
  admin: boolean;
  query: string;
  onQuery: (query: string) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  playSeries: (series: string) => Promise<void>;
}) {
  const styles = useStyles();
  const grid = usePosterColumns();
  const catalog = useMemo(() => new Catalog(api), [api]);
  const state = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot);
  const [artwork, setArtwork] = useState<Item | null>(null);
  useEffect(() => {
    const timer = setTimeout(() => void run(() => catalog.refresh({ query })), 200);
    return () => {
      clearTimeout(timer);
      catalog.clear();
    };
  }, [catalog, query, run]);
  const change = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work();
      await catalog.refresh({ query });
    });
  const itemActions = (item: Item): PosterAction[] => {
    const completion = item.kind === "music" ? "played" : "watched";
    return [
      {
        title: item.position && !item.watched ? "Resume" : "Play",
        disabled: item.available === false,
        action: () => void run(() => play(item)),
      },
      {
        title: item.favorite ? "Remove from favorites" : "Add to favorites",
        action: () =>
          change(() =>
            api.request(`/api/v1/items/${item.id}/favorite`, item.favorite ? "DELETE" : "PUT"),
          ),
      },
      {
        title: item.watched ? `Mark as not ${completion}` : `Mark as ${completion}`,
        action: () =>
          change(() =>
            api.request(`/api/v1/items/${item.id}/watched`, "PUT", { watched: !item.watched }),
          ),
      },
      ...(admin
        ? [
            { title: "Artwork", action: () => setArtwork(item) },
            {
              title: "Scan library",
              action: () =>
                void run(async () => {
                  await api.request(`/api/v1/libraries/${item.library_id}/scan`, "POST");
                }),
            },
          ]
        : []),
    ];
  };
  return (
    <>
      <FlatList
        key={grid.columns}
        numColumns={grid.columns}
        onLayout={grid.onLayout}
        accessibilityState={{ busy: state.loading }}
        data={state.items}
        keyExtractor={(item) => item.id}
        onEndReachedThreshold={1.5}
        onEndReached={() => {
          if (state.nextCursor !== null && !state.loading) void run(() => catalog.more());
        }}
        ListHeaderComponent={
          <View>
            <Text accessibilityRole="header" style={[styles.heading, { marginTop: 4 }]}>
              Library
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 20 }}>
              <SearchField
                style={{ flex: 1, maxWidth: 420 }}
                value={query}
                onChangeText={onQuery}
                accessibilityLabel="Search"
                placeholder="Search library"
              />
              <IconButton
                icon="refresh"
                label="Refresh library"
                disabled={state.loading}
                action={() => void run(() => catalog.refresh({ query }))}
              />
            </View>
            {query === "" && (
              <ContinueWatching
                api={api}
                version={state.items}
                run={run}
                play={(item) =>
                  void run(() => (item.series_id ? playSeries(item.series_id) : play(item)))
                }
              />
            )}
          </View>
        }
        ListEmptyComponent={
          state.loading ? undefined : (
            <Text style={styles.muted}>
              {query ? "No matching items" : "Your library is empty"}
            </Text>
          )
        }
        renderItem={({ item }) => (
          <MediaPoster
            api={api}
            artwork={item.artwork}
            title={item.title}
            meta={itemMeta(item)}
            progress={item.watched ? undefined : (item.position ?? 0) / (item.duration || 1)}
            columns={grid.columns}
            open={() => void run(() => play(item))}
            actions={() => itemActions(item)}
          />
        )}
      />
      {artwork && (
        <ArtworkDialog
          api={api}
          kind="item"
          id={artwork.id}
          title={artwork.title}
          run={run}
          onChange={async (value) => catalog.updateArtwork(artwork.id, value)}
          close={() => setArtwork(null)}
        />
      )}
    </>
  );
}
