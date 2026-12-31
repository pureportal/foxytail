import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { ChoiceKind, Collection, CollectionChoice } from "@foxytail/contracts";
import { Collections as Model, collectionChoiceKinds } from "@foxytail/features";
import type { MenuEntry } from "./ActionMenu";
import { CollectionCards } from "./CollectionCards";
import { CollectionForm } from "./CollectionForm";
import { CollectionPicker } from "./CollectionPicker";
import { showDialog } from "./ConfirmDialog";
import { Button, IconButton, useStyles } from "./controls";
import { KeptScreen } from "./KeptScreen";
import { PageHeading, Tabs } from "./PageHeading";
import { SavedEntries, type SavedEntry } from "./SavedEntries";
import { Text } from "./ThemedText";
import { useBack } from "./useBack";
import { WatchlistFilters } from "./WatchlistFilters";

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
  const linked = opened === "watchlist" ? null : opened;
  const [mode, setMode] = useState<"collections" | "watchlist">(
    opened === "watchlist" ? opened : "collections",
  );
  const [opening, setOpening] = useState(linked);
  const [form, setForm] = useState<{ selected?: Collection } | null>(null);
  const [picking, setPicking] = useState(false);
  const loadedModel = useRef<Model | null>(null);
  useEffect(() => {
    const returning = loadedModel.current === model;
    loadedModel.current = model;
    void run(async () => {
      if (returning) return model.reloadWatchlist();
      await model.refresh();
      if (linked) await model.select(linked);
    });
  }, [model, linked, run]);
  const disabled = state.loading || state.busy;
  const watchlist = mode === "watchlist";
  const selected = state.selected ?? state.collections.find((entry) => entry.id === opening);
  const shown = Boolean(state.selected ?? opening);
  const kinds: ChoiceKind[] = shown
    ? collectionChoiceKinds(state.libraries.find((library) => library.id === selected?.libraryId))
    : ["movie", "series"];
  const select = (collection: Collection) => {
    setOpening(collection.id);
    void run(async () => {
      try {
        await model.select(collection.id);
      } catch (error) {
        setOpening(null);
        throw error;
      }
    });
  };
  const back = () => {
    setOpening(null);
    void run(() => model.select(""));
  };
  useBack(back, shown);
  const remove = (collection: Collection) =>
    showDialog(`Delete ${collection.name}?`, "Your media files will be kept.", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Delete",
        style: "destructive",
        onPress: () => {
          setOpening(null);
          void run(() => model.delete(collection));
        },
      },
    ]);
  const entryActions = (row: SavedEntry, index: number): MenuEntry[] => [
    {
      title: "Move up",
      icon: "arrowUp",
      disabled: disabled || index === 0,
      action: () =>
        void run(() =>
          model.edit({ type: "move", entryId: row.id, beforeId: state.entries[index - 1]!.id }),
        ),
    },
    {
      title: "Move down",
      icon: "arrowDown",
      disabled: disabled || index + 1 >= state.entries.length,
      action: () =>
        void run(() =>
          model.edit({ type: "move", entryId: state.entries[index + 1]!.id, beforeId: row.id }),
        ),
    },
    {
      title: "Remove from collection",
      icon: "close",
      disabled,
      action: () => void run(() => model.edit({ type: "remove", entryId: row.id })),
    },
  ];
  const filtered =
    Boolean(state.library) ||
    Boolean(state.watchlistFilter.kind) ||
    Boolean(state.watchlistFilter.query.trim()) ||
    state.watchlistFilter.available;
  return (
    <View style={{ flex: 1 }}>
      <KeptScreen active={!shown}>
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
          {watchlist ? (
            <IconButton
              icon="plus"
              label="Add titles"
              disabled={disabled}
              action={() => setPicking(true)}
            />
          ) : (
            <IconButton
              icon="plus"
              label="Create collection"
              disabled={disabled || !state.libraries.length}
              action={() => setForm({})}
            />
          )}
        </PageHeading>
        {watchlist ? (
          <SavedEntries
            api={api}
            model={model}
            run={run}
            rows={state.watchlist}
            header={<WatchlistFilters model={model} run={run} />}
            empty={filtered ? "No matching titles" : "Your watchlist is empty"}
            open={open}
            more={state.watchlistCursor ? () => model.more("watchlist") : null}
            refresh={() => model.refresh()}
          />
        ) : (
          <CollectionCards
            model={model}
            run={run}
            open={select}
            rename={(collection) => setForm({ selected: collection })}
            remove={remove}
          />
        )}
      </KeptScreen>
      {shown && (
        <SavedEntries
          api={api}
          model={model}
          run={run}
          rows={state.entries}
          header={
            <>
              <View style={styles.row}>
                <Button preferredFocus icon="back" title="Back to collections" action={back} />
              </View>
              <View style={[styles.row, { justifyContent: "space-between", marginBottom: 8 }]}>
                <Text accessibilityRole="header" style={[styles.heading, { flexShrink: 1 }]}>
                  {selected?.name}
                </Text>
                <View style={styles.row}>
                  <Button
                    primary
                    icon="plus"
                    title="Add items"
                    disabled={disabled || !state.selected || !kinds.length}
                    action={() => setPicking(true)}
                  />
                  <IconButton
                    icon="edit"
                    label="Rename collection"
                    disabled={disabled || !state.selected}
                    action={() => setForm({ selected: state.selected! })}
                  />
                  <IconButton
                    icon="trash"
                    label="Delete collection"
                    disabled={disabled || !state.selected}
                    action={() => remove(state.selected!)}
                  />
                </View>
              </View>
            </>
          }
          empty="No items yet"
          open={open}
          more={state.entryCursor ? () => model.more("entries") : null}
          refresh={() => model.select(state.selected?.id ?? "")}
          entries={entryActions}
        />
      )}
      {form && (
        <CollectionForm
          model={model}
          run={run}
          selected={form.selected}
          close={() => setForm(null)}
        />
      )}
      {picking && (
        <CollectionPicker
          api={api}
          model={model}
          run={run}
          kinds={kinds}
          watchlist={!shown}
          close={() => setPicking(false)}
        />
      )}
    </View>
  );
}
