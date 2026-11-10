import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { CatalogSection, CatalogSort, Item } from "@foxytail/contracts";
import {
  Catalog,
  catalogSectionLabels,
  catalogSortLabels,
  itemTitle,
  titleTargetLabels,
  type TitleTarget,
} from "@foxytail/features";
import { Choice } from "./Choice";
import { Button, IconButton, SearchField, useStyles } from "./controls";
import { MediaPoster, usePosterColumns, type PosterAction } from "./MediaPoster";
import { ArtworkDialog } from "./ArtworkEditor";
import { ContinueWatching } from "./ContinueWatching";
import { useListMemory } from "./useListMemory";
import { Text } from "./ThemedText";

function itemMeta(item: Item) {
  const year = typeof item.metadata.year === "number" ? item.metadata.year : null;
  const genre = Array.isArray(item.metadata.genres)
    ? item.metadata.genres.find((value): value is string => typeof value === "string")
    : undefined;
  return [year, genre].filter(Boolean).join(" · ") || undefined;
}

const sections: CatalogSection[] = ["movies", "series", "music", "books"];
const sortOptions = (Object.entries(catalogSortLabels) as [CatalogSort, string][]).map(
  ([id, label]) => ({ id, label }),
);

function titleOnly(target: TitleTarget | null) {
  return target !== null && target.type !== "movie";
}

export function Library({
  api,
  admin,
  unlocked,
  query,
  onQuery,
  run,
  play,
  playSeries,
  open,
}: {
  api: Api;
  admin: boolean;
  unlocked: boolean;
  query: string;
  onQuery: (query: string) => void;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  playSeries: (series: string) => Promise<void>;
  open: (target: TitleTarget) => void;
}) {
  const styles = useStyles();
  const grid = usePosterColumns();
  const catalog = useMemo(() => new Catalog(api), [api]);
  const state = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot);
  const [artwork, setArtwork] = useState<Item | null>(null);
  const memory = useListMemory<Item>("library");
  const openItem = (item: Item, target: TitleTarget) => {
    memory.remember(item.id);
    open(target);
  };
  const [section, setSection] = useState<CatalogSection | "">("");
  const [sort, setSort] = useState<CatalogSort>("added");
  const [unwatched, setUnwatched] = useState(false);
  const [favorites, setFavorites] = useState(false);
  const reload = () =>
    catalog.refresh({
      query,
      group_titles: !favorites,
      ...(section ? { section } : {}),
      ...(sort === "added" ? {} : { sort }),
      ...(unwatched ? { unwatched } : {}),
      ...(favorites ? { favorites } : {}),
    });
  useEffect(() => {
    const timer = setTimeout(() => void run(reload), 200);
    return () => {
      clearTimeout(timer);
      catalog.clear();
    };
  }, [catalog, query, section, sort, unwatched, favorites, run]);
  const browsing = query === "" && !section && !unwatched && !favorites;
  const change = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work();
      await reload();
    });
  const itemActions = (item: Item, target: TitleTarget | null): PosterAction[] => {
    const completion = item.kind === "music" ? "played" : "watched";
    return [
      ...(titleOnly(target)
        ? []
        : [
            {
              title: item.position && !item.watched ? "Resume" : "Play",
              disabled: item.available === false,
              action: () => void run(() => play(item)),
            },
          ]),
      ...(target
        ? [{ title: titleTargetLabels[target.type], action: () => openItem(item, target) }]
        : []),
      ...(titleOnly(target)
        ? []
        : [
            {
              title: item.favorite ? "Remove from favorites" : "Add to favorites",
              action: () =>
                change(() =>
                  api.request(
                    `/api/v1/items/${item.id}/favorite`,
                    item.favorite ? "DELETE" : "PUT",
                  ),
                ),
            },
            {
              title: item.watched ? `Mark as not ${completion}` : `Mark as ${completion}`,
              action: () =>
                change(() =>
                  api.request(`/api/v1/items/${item.id}/watched`, "PUT", {
                    watched: !item.watched,
                  }),
                ),
            },
          ]),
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
        {...memory.listProps}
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
                action={() => void run(reload)}
              />
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              <View style={{ flexDirection: "row", alignItems: "center", marginBottom: 12 }}>
                <Button title="All" selected={!section} action={() => setSection("")} />
                {[...sections, ...(unlocked ? (["adult"] as const) : [])].map((value) => (
                  <Button
                    key={value}
                    title={catalogSectionLabels[value]}
                    selected={section === value}
                    action={() => setSection(value)}
                  />
                ))}
                <Choice label="Sort" options={sortOptions} value={sort} change={setSort} />
                <Button
                  title="Unwatched"
                  selected={unwatched}
                  action={() => setUnwatched((value) => !value)}
                />
                <Button
                  title="Favorites"
                  selected={favorites}
                  action={() => setFavorites((value) => !value)}
                />
              </View>
            </ScrollView>
            {browsing && (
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
              {browsing ? "Your library is empty" : "No matching items"}
            </Text>
          )
        }
        renderItem={({ item }) => {
          const target = itemTitle(item);
          return (
            <MediaPoster
              api={api}
              artwork={item.artwork}
              title={item.parent_title ?? item.title}
              meta={itemMeta(item)}
              progress={
                titleOnly(target) || item.watched
                  ? undefined
                  : (item.position ?? 0) / (item.duration || 1)
              }
              columns={grid.columns}
              open={target ? () => openItem(item, target) : undefined}
              {...memory.focusProps(item.id)}
              actions={() => itemActions(item, target)}
            />
          );
        }}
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
