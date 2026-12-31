import { useSyncExternalStore, type ReactElement } from "react";
import { FlatList, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { CollectionChoice } from "@foxytail/contracts";
import {
  collectionChoiceIcon,
  collectionChoiceLabel,
  watchlistTarget,
  type Collections,
} from "@foxytail/features";
import type { MenuEntry } from "./ActionMenu";
import { LoadFailed, Loading, pageScroll } from "./controls";
import { EmptyCatalog } from "./EmptyCatalog";
import { MediaPoster, usePosterColumns } from "./MediaPoster";
import { useEndlessList } from "./useEndlessList";
import { usePullToRefresh } from "./usePullToRefresh";
import { gridWindow } from "./gridWindow";

export type SavedEntry = { id: string; choice: CollectionChoice };

const opens = (choice: CollectionChoice) => choice.target.type !== "item" || choice.available;

export function SavedEntries({
  api,
  model,
  run,
  rows,
  header,
  empty,
  open,
  more,
  refresh,
  entries,
}: {
  api: Api;
  model: Collections;
  run: (work: () => Promise<void>) => Promise<void>;
  rows: SavedEntry[];
  header: ReactElement;
  empty: string;
  open: (choice: CollectionChoice) => Promise<void>;
  more: (() => Promise<void>) | null;
  refresh: () => Promise<void>;
  entries?: (row: SavedEntry, index: number) => MenuEntry[];
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const columns = usePosterColumns();
  const pullRefresh = usePullToRefresh(run, refresh);
  const disabled = state.loading || state.busy;
  const endless = useEndlessList(more !== null, disabled, () => {
    if (more) void run(more);
  });
  const actions = (row: SavedEntry, index: number): MenuEntry[] => {
    const target = watchlistTarget(row.choice.target);
    return [
      ...(opens(row.choice)
        ? [
            {
              title: "Open",
              icon: "info" as const,
              action: () => void run(() => open(row.choice)),
            },
          ]
        : []),
      ...(target
        ? [
            {
              title: row.choice.watchlisted ? "Remove from watchlist" : "Add to watchlist",
              icon: "watchlist" as const,
              disabled,
              action: () => void run(() => model.watch(target, !row.choice.watchlisted)),
            },
          ]
        : []),
      ...(entries?.(row, index) ?? []),
    ];
  };
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      refreshControl={pullRefresh}
      key={columns}
      numColumns={columns}
      {...gridWindow}
      data={rows}
      keyExtractor={(row) => row.id}
      {...endless}
      ListHeaderComponent={header}
      ListEmptyComponent={
        state.loading ? (
          <Loading label="Loading saved items" />
        ) : state.failed ? (
          <LoadFailed retry={() => void run(refresh)} />
        ) : (
          <EmptyCatalog title={empty} />
        )
      }
      renderItem={({ item: row, index }) => {
        const icon = collectionChoiceIcon(row.choice);
        return (
          <MediaPoster
            api={api}
            artwork={row.choice.artwork}
            icon={icon}
            shape={icon === "music" ? "square" : "poster"}
            title={row.choice.title}
            accessibilityLabel={collectionChoiceLabel(row.choice)}
            meta={row.choice.year ? String(row.choice.year) : undefined}
            unavailable={!row.choice.available}
            columns={columns}
            open={opens(row.choice) ? () => void run(() => open(row.choice)) : undefined}
            actions={() => actions(row, index)}
          />
        );
      }}
    />
  );
}
