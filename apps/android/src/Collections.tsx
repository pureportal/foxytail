import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { Alert, FlatList, TextInput, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { CollectionChoice } from "@foxytail/contracts";
import {
  Collections as Model,
  collectionChoiceLabel,
  collectionTargetKey,
} from "@foxytail/features";
import {
  focusScrollEdge,
  listEndPadding,
  Button,
  Chip,
  ChipRow,
  IconButton,
  useStyles,
} from "./controls";
import { PageHeading, Tabs } from "./PageHeading";
import { usePullToRefresh } from "./usePullToRefresh";

export function Collections({
  api,
  run,
  open,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (choice: CollectionChoice) => Promise<void>;
}) {
  const styles = useStyles();
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [mode, setMode] = useState<"collections" | "watchlist">("collections");
  const [name, setName] = useState("");
  const [rename, setRename] = useState("");
  const [query, setQuery] = useState("");
  const disabled = state.loading || state.busy;
  const pullRefresh = usePullToRefresh(run, () => model.refresh());
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [model, run]);
  useEffect(() => {
    setRename(state.selected?.name ?? "");
  }, [state.selected]);
  const saved =
    mode === "watchlist"
      ? state.watchlist.map((entry) => ({
          id: entry.id,
          choice: entry.choice,
          index: -1,
          saved: true,
        }))
      : state.entries.map((entry, index) => ({
          id: entry.id,
          choice: entry.choice,
          index,
          saved: true,
        }));
  const choices =
    mode === "watchlist" || state.selected
      ? state.choices.map((choice) => ({
          id: collectionTargetKey(choice.target),
          choice,
          index: -1,
          saved: false,
        }))
      : [];
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      fadingEdgeLength={focusScrollEdge}
      contentContainerStyle={{ paddingBottom: listEndPadding }}
      refreshControl={pullRefresh}
      data={[...saved, ...choices]}
      keyExtractor={(entry) => `${entry.saved ? "saved" : "choice"}:${entry.id}`}
      ListHeaderComponent={
        <>
          <PageHeading
            title={mode === "collections" ? "Collections" : "Watchlist"}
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
          </PageHeading>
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
          {mode === "collections" && (
            <>
              <TextInput
                accessibilityLabel="Collection name"
                style={styles.input}
                value={name}
                maxLength={120}
                editable={!disabled}
                onChangeText={setName}
              />
              <Button
                title="Create collection"
                disabled={disabled || !state.library || !name.trim()}
                action={() =>
                  void run(async () => {
                    await model.create(name);
                    setName("");
                  })
                }
              />
              <View style={styles.row}>
                {state.collections.map((collection) => (
                  <Button
                    key={collection.id}
                    title={collection.name}
                    selected={state.selected?.id === collection.id}
                    disabled={disabled}
                    action={() => void run(() => model.select(collection.id))}
                  />
                ))}
              </View>
              {state.collectionCursor && (
                <Button
                  title="More collections"
                  disabled={disabled}
                  action={() => void run(() => model.more("collections"))}
                />
              )}
              {state.selected && (
                <>
                  <TextInput
                    accessibilityLabel="Rename collection"
                    style={styles.input}
                    value={rename}
                    maxLength={120}
                    editable={!disabled}
                    onChangeText={setRename}
                  />
                  <Button
                    title="Rename collection"
                    disabled={disabled || !rename.trim()}
                    action={() => void run(() => model.rename(rename))}
                  />
                  <Button
                    title="Delete collection"
                    disabled={disabled}
                    action={() =>
                      Alert.alert(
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
                </>
              )}
            </>
          )}
          {(mode === "watchlist" || state.selected) && (
            <>
              <TextInput
                accessibilityLabel="Find items"
                style={styles.input}
                value={query}
                maxLength={200}
                editable={!disabled}
                onChangeText={setQuery}
              />
              <Button
                title="Search items"
                disabled={disabled}
                action={() => void run(() => model.search(query))}
              />
            </>
          )}
        </>
      }
      renderItem={({ item: row }) => (
        <View style={styles.item}>
          <Text style={styles.text}>{collectionChoiceLabel(row.choice)}</Text>
          {row.saved && !row.choice.available && <Text>Unavailable</Text>}
          {row.saved && (
            <Button
              title={row.choice.target.type === "item" ? "Play" : "Open"}
              disabled={disabled || (row.choice.target.type === "item" && !row.choice.available)}
              action={() => void run(() => open(row.choice))}
            />
          )}
          {row.choice.kind !== "music" && (
            <Button
              title={row.choice.watchlisted ? "Remove from watchlist" : "Add to watchlist"}
              disabled={disabled}
              action={() => void run(() => model.watch(row.choice, !row.choice.watchlisted))}
            />
          )}
          {mode === "collections" && !row.saved && (
            <Button
              title="Add to collection"
              disabled={
                disabled ||
                state.entries.some(
                  (entry) =>
                    collectionTargetKey(entry.choice.target) ===
                    collectionTargetKey(row.choice.target),
                )
              }
              action={() => void run(() => model.edit({ type: "add", target: row.choice.target }))}
            />
          )}
          {mode === "collections" && row.saved && (
            <View style={styles.row}>
              <Button
                title="Move up"
                disabled={disabled || row.index <= 0}
                action={() =>
                  void run(() =>
                    model.edit({
                      type: "move",
                      entry_id: row.id,
                      before_id: state.entries[row.index - 1].id,
                    }),
                  )
                }
              />
              <Button
                title="Move down"
                disabled={disabled || row.index + 1 >= state.entries.length}
                action={() =>
                  void run(() =>
                    model.edit({
                      type: "move",
                      entry_id: state.entries[row.index + 1].id,
                      before_id: row.id,
                    }),
                  )
                }
              />
              <Button
                title="Remove"
                disabled={disabled}
                action={() => void run(() => model.edit({ type: "remove", entry_id: row.id }))}
              />
            </View>
          )}
        </View>
      )}
      ListFooterComponent={
        <>
          {mode === "collections" && state.entryCursor && (
            <Button
              title="More entries"
              disabled={disabled}
              action={() => void run(() => model.more("entries"))}
            />
          )}
          {mode === "watchlist" && state.watchlistCursor && (
            <Button
              title="More watchlist entries"
              disabled={disabled}
              action={() => void run(() => model.more("watchlist"))}
            />
          )}
          {state.choiceCursor && (
            <Button
              title="More choices"
              disabled={disabled}
              action={() => void run(() => model.more("choices"))}
            />
          )}
        </>
      }
    />
  );
}
