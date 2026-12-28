import { showDialog } from "./ConfirmDialog";
import { Text } from "./ThemedText";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { ChoiceKind, CollectionChoice } from "@foxytail/contracts";
import {
  Collections as Model,
  collectionChoiceIcon,
  collectionChoiceKinds,
  collectionChoiceLabel,
  watchlistTarget,
} from "@foxytail/features";
import {
  pageScroll,
  Button,
  Chip,
  ChipRow,
  IconButton,
  Input,
  Loading,
  useStyles,
} from "./controls";
import { MediaPoster, usePosterColumns, type PosterAction } from "./MediaPoster";
import { PageHeading, Tabs } from "./PageHeading";
import { CollectionPicker } from "./CollectionPicker";
import { WatchlistFilters } from "./WatchlistFilters";
import { usePullToRefresh } from "./usePullToRefresh";

export function Collections({
  api,
  opened,
  run,
  open,
}: {
  api: Api;
  opened: string | null;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (choice: CollectionChoice) => Promise<void>;
}) {
  const styles = useStyles();
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const grid = usePosterColumns();
  const [mode, setMode] = useState<"collections" | "watchlist">(
    opened === "watchlist" ? opened : "collections",
  );
  const [name, setName] = useState("");
  const [rename, setRename] = useState("");
  const [picking, setPicking] = useState(false);
  const disabled = state.loading || state.busy;
  const pullRefresh = usePullToRefresh(run, () => model.refresh());
  const loadedModel = useRef<Model | null>(null);
  useEffect(() => {
    const returning = loadedModel.current === model;
    loadedModel.current = model;
    void run(async () => {
      if (returning) return model.reloadWatchlist();
      await model.refresh();
      if (opened && opened !== "watchlist") await model.select(opened);
    });
  }, [model, opened, run]);
  useEffect(() => {
    setRename(state.selected?.name ?? "");
  }, [state.selected]);
  const watchlist = mode === "watchlist";
  const kinds: ChoiceKind[] = watchlist
    ? ["movie", "series"]
    : collectionChoiceKinds(
        state.libraries.find((library) => library.id === state.selected?.libraryId),
      );
  const rows = watchlist
    ? state.watchlist.map((entry) => ({ id: entry.id, choice: entry.choice, index: -1 }))
    : state.selected
      ? state.entries.map((entry, index) => ({ id: entry.id, choice: entry.choice, index }))
      : [];
  function actions(row: (typeof rows)[number]): PosterAction[] {
    const target = watchlistTarget(row.choice.target);
    const watch: PosterAction[] = target
      ? [
          {
            title: row.choice.watchlisted ? "Remove from watchlist" : "Add to watchlist",
            action: () => void run(() => model.watch(target, !row.choice.watchlisted)),
          },
        ]
      : [];
    if (watchlist) return watch;
    return [
      ...watch,
      {
        title: "Move up",
        disabled: row.index <= 0,
        action: () =>
          void run(() =>
            model.edit({
              type: "move",
              entryId: row.id,
              beforeId: state.entries[row.index - 1]!.id,
            }),
          ),
      },
      {
        title: "Move down",
        disabled: row.index + 1 >= state.entries.length,
        action: () =>
          void run(() =>
            model.edit({
              type: "move",
              entryId: state.entries[row.index + 1]!.id,
              beforeId: row.id,
            }),
          ),
      },
      {
        title: "Remove from collection",
        action: () => void run(() => model.edit({ type: "remove", entryId: row.id })),
      },
    ];
  }
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      refreshControl={pullRefresh}
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      {...grid.window}
      data={rows}
      keyExtractor={(row) => row.id}
      onEndReachedThreshold={1.5}
      onEndReached={() => {
        if (disabled) return;
        if (watchlist && state.watchlistCursor) void run(() => model.more("watchlist"));
        if (!watchlist && state.entryCursor) void run(() => model.more("entries"));
      }}
      ListHeaderComponent={
        <>
          <PageHeading
            title={watchlist ? "Watchlist" : "Collections"}
            tabs={
              <Tabs
                options={[
                  ["collections", "Collections"],
                  ["watchlist", "Watchlist"],
                ]}
                value={mode}
                change={setMode}
              />
            }
          >
            <IconButton
              icon="refresh"
              label="Refresh saved items"
              disabled={disabled}
              action={() => void run(() => model.refresh())}
            />
            {(watchlist || state.selected) && (
              <Button
                primary
                icon="plus"
                title={watchlist ? "Add titles" : "Add items"}
                disabled={disabled || !kinds.length}
                action={() => setPicking(true)}
              />
            )}
          </PageHeading>
          {watchlist ? (
            <WatchlistFilters model={model} run={run} />
          ) : (
            <View style={styles.form}>
              {state.libraries.length > 1 && (
                <ChipRow>
                  <Chip
                    title="All libraries"
                    disabled={disabled}
                    selected={!state.library}
                    action={() => void run(() => model.filter(""))}
                  />
                  {state.libraries.map((library) => (
                    <Chip
                      key={library.id}
                      title={library.name}
                      disabled={disabled}
                      selected={state.library === library.id}
                      action={() => void run(() => model.filter(library.id))}
                    />
                  ))}
                </ChipRow>
              )}
              <View style={styles.row}>
                <Input
                  accessibilityLabel="Collection name"
                  placeholder="New collection"
                  style={{ flex: 1, maxWidth: 360 }}
                  value={name}
                  maxLength={120}
                  editable={!disabled}
                  onChangeText={setName}
                />
                <Button
                  icon="plus"
                  title="Create collection"
                  disabled={disabled || !state.library || !name.trim()}
                  action={() =>
                    void run(async () => {
                      await model.create(name);
                      setName("");
                    })
                  }
                />
              </View>
              {state.collections.length > 0 && (
                <ChipRow>
                  {state.collections.map((collection) => (
                    <Chip
                      key={collection.id}
                      title={collection.name}
                      selected={state.selected?.id === collection.id}
                      disabled={disabled}
                      action={() => void run(() => model.select(collection.id))}
                    />
                  ))}
                  {state.collectionCursor && (
                    <Chip
                      title="More collections"
                      disabled={disabled}
                      action={() => void run(() => model.more("collections"))}
                    />
                  )}
                </ChipRow>
              )}
              {state.selected && (
                <View style={styles.row}>
                  <Input
                    accessibilityLabel="Rename collection"
                    style={{ flex: 1, maxWidth: 360 }}
                    value={rename}
                    maxLength={120}
                    editable={!disabled}
                    onChangeText={setRename}
                  />
                  <Button
                    title="Rename"
                    label="Rename collection"
                    disabled={disabled || !rename.trim()}
                    action={() => void run(() => model.rename(rename))}
                  />
                  <Button
                    title="Delete collection"
                    destructive
                    disabled={disabled}
                    action={() =>
                      showDialog(
                        `Delete ${state.selected!.name}?`,
                        "Its saved entries will be removed.",
                        [
                          { text: "Cancel", style: "cancel" },
                          {
                            text: "Delete",
                            style: "destructive",
                            onPress: () => void run(() => model.delete()),
                          },
                        ],
                      )
                    }
                  />
                </View>
              )}
            </View>
          )}
          {picking && (
            <CollectionPicker
              api={api}
              model={model}
              run={run}
              kinds={kinds}
              watchlist={watchlist}
              close={() => setPicking(false)}
            />
          )}
        </>
      }
      ListEmptyComponent={
        state.loading ? (
          <Loading label="Loading saved items" />
        ) : watchlist ? (
          <Text style={styles.muted}>
            {state.watchlistFilter.kind ||
            state.watchlistFilter.query.trim() ||
            state.watchlistFilter.available ||
            state.library
              ? "No matching titles"
              : "Your watchlist is empty"}
          </Text>
        ) : state.selected ? (
          <Text style={styles.muted}>No items yet</Text>
        ) : undefined
      }
      renderItem={({ item: row }) => {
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
            columns={grid.columns}
            disabled={disabled || (row.choice.target.type === "item" && !row.choice.available)}
            open={() => void run(() => open(row.choice))}
            actions={() => actions(row)}
          />
        );
      }}
    />
  );
}
