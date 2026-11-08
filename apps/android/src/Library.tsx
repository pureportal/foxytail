import { useEffect, useMemo, useSyncExternalStore } from "react";
import { FlatList } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { Catalog } from "@foxytail/features";
import { Button } from "./controls";
import { MediaPoster, usePosterColumns, type PosterAction } from "./MediaPoster";
import { ArtworkEditor } from "./ArtworkEditor";

export function Library({
  api,
  admin,
  query,
  run,
  play,
}: {
  api: Api;
  admin: boolean;
  query: string;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
}) {
  const grid = usePosterColumns();
  const catalog = useMemo(() => new Catalog(api), [api]);
  const state = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot);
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
        <Button
          title="Refresh library"
          disabled={state.loading}
          action={() => void run(() => catalog.refresh({ query }))}
        />
      }
      renderItem={({ item }) => (
        <MediaPoster
          api={api}
          artwork={item.artwork}
          title={item.title}
          columns={grid.columns}
          open={() => void run(() => play(item))}
          actions={() => itemActions(item)}
        >
          {admin && (
            <ArtworkEditor
              api={api}
              kind="item"
              id={item.id}
              title={item.title}
              run={run}
              onChange={async (artwork) => catalog.updateArtwork(item.id, artwork)}
            />
          )}
          <Button title="Play" action={() => void run(() => play(item))} />
        </MediaPoster>
      )}
    />
  );
}
