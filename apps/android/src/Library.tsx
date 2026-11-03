import { useEffect, useMemo, useSyncExternalStore } from "react";
import { FlatList } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { Catalog } from "@foxytail/features";
import { Button } from "./controls";
import { MediaPoster, usePosterColumns } from "./MediaPoster";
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
  return (
    <FlatList
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      accessibilityState={{ busy: state.loading }}
      data={state.items}
      keyExtractor={(item) => item.id}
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
      ListFooterComponent={
        state.nextCursor !== null ? (
          <Button
            title="More items"
            disabled={state.loading}
            action={() => void run(() => catalog.more())}
          />
        ) : undefined
      }
    />
  );
}
