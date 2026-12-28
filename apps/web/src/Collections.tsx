import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
} from "react";
import type { Api } from "@foxytail/sdk";
import type { ChoiceKind, Collection, CollectionChoice } from "@foxytail/contracts";
import {
  Collections as Model,
  collectionChoiceKinds,
  collectionChoiceLabel,
  watchlistTarget,
  collectionChoiceIcon,
} from "@foxytail/features";
import { useConfirm } from "./Confirmation";
import { ActionDialog } from "./ActionDialog";
import { CollectionForm, CollectionPicker } from "./CollectionForms";
import { useContextMenu } from "./ContextMenu";
import { Icon } from "./Icon";
import { Modal } from "./Modal";
import { MediaPoster } from "./MediaPoster";
import { SectionSpinner } from "./Spinner";
import "./collections.css";
import { TabIndicator } from "./TabIndicator";
import { Watchlist } from "./Watchlist";
import { useBrowsingChoice } from "./useBrowsingPreferences";

function coverHue(name: string) {
  return Array.from(name).reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) % 360,
    7,
  );
}

function CollectionCard({
  collection,
  disabled,
  onOpen,
  onRename,
  onDelete,
}: {
  collection: Collection;
  disabled: boolean;
  onOpen: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const context = useContextMenu(`${collection.name} actions`, () => [
    { label: "Open", icon: "collections", onSelect: onOpen },
    { label: "Rename", icon: "edit", onSelect: onRename },
    "separator",
    { label: "Delete collection", icon: "trash", danger: true, onSelect: onDelete },
  ]);
  return (
    <li>
      <button disabled={disabled} onClick={onOpen} {...context.triggerProps}>
        <span
          className="collection-cover"
          style={{ "--cover-hue": coverHue(collection.name) } as CSSProperties}
        >
          <Icon name="collections" />
        </span>
        <strong>{collection.name}</strong>
        <span>
          {collection.entryCount} {collection.entryCount === 1 ? "item" : "items"}
        </span>
      </button>
      {context.menu}
    </li>
  );
}

export function Collections({
  api,
  run,
  open,
  opened,
  onList,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (choice: CollectionChoice) => Promise<void>;
  opened: string | null;
  onList: () => void;
}) {
  const confirm = useConfirm();
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [chosenMode, setMode] = useBrowsingChoice(
    api,
    "collections-view",
    ["collections", "watchlist"] as const,
    "collections",
  );
  const linked = opened === "watchlist" ? null : opened;
  const mode = opened ? (linked ? "collections" : "watchlist") : chosenMode;
  const showList = (next: typeof mode) => {
    setMode(next);
    if (opened) onList();
  };
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState<Collection | null>(null);
  const disabled = state.busy || state.loading;
  const loadedModel = useRef<Model | null>(null);
  useEffect(() => {
    const returning = loadedModel.current === model;
    loadedModel.current = model;
    void run(async () => {
      await (returning ? model.reloadWatchlist() : model.refresh());
      if (linked) await model.select(linked);
    });
  }, [model, run, linked]);
  const selected = mode === "collections" ? state.selected : null;
  const entries = state.entries;
  const kinds: ChoiceKind[] = selected
    ? collectionChoiceKinds(state.libraries.find((library) => library.id === selected.libraryId))
    : ["movie", "series"];
  return (
    <section className="collections-page" aria-label="Saved library" aria-busy={state.loading}>
      {selected && (
        <button
          className="media-back button-with-icon"
          disabled={disabled}
          onClick={() => {
            setEditing(false);
            showList("collections");
            void run(() => model.select(""));
          }}
        >
          <Icon name="back" />
          Back to collections
        </button>
      )}
      <div className="page-heading">
        <h1>{selected?.name ?? (mode === "collections" ? "Collections" : "Watchlist")}</h1>
        {!selected && (
          <nav className="view-tabs" aria-label="Saved views">
            <TabIndicator />
            <button
              aria-current={mode === "collections" ? "page" : undefined}
              onClick={() => showList("collections")}
            >
              Collections
            </button>
            <button
              aria-current={mode === "watchlist" ? "page" : undefined}
              onClick={() => showList("watchlist")}
            >
              Watchlist
            </button>
          </nav>
        )}
        <div className="actions">
          {!selected && (
            <>
              {mode === "collections" && state.libraries.length > 1 && (
                <select
                  className="collection-library"
                  aria-label="Library"
                  value={state.library}
                  disabled={disabled}
                  onChange={(event) => void run(() => model.filter(event.target.value))}
                >
                  <option value="">All libraries</option>
                  {state.libraries.map((library) => (
                    <option key={library.id} value={library.id}>
                      {library.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                className="icon-button"
                aria-label="Refresh saved items"
                disabled={disabled}
                onClick={() => void run(() => model.refresh())}
              >
                <Icon name="refresh" />
              </button>
            </>
          )}
          {selected || mode === "watchlist" ? (
            <ActionDialog
              label={selected ? "Add items" : "Add titles"}
              icon="plus"
              primary
              disabled={disabled || !kinds.length}
              className="collection-picker-modal"
            >
              {() => (
                <CollectionPicker
                  api={api}
                  model={model}
                  run={run}
                  kinds={kinds}
                  watchlist={!selected}
                />
              )}
            </ActionDialog>
          ) : state.libraries.length > 0 ? (
            <ActionDialog
              label="Create collection"
              icon="plus"
              primary
              disabled={disabled || !state.libraries.length}
            >
              {(close) => <CollectionForm model={model} run={run} close={close} />}
            </ActionDialog>
          ) : null}
          {selected && (
            <button
              className="button-with-icon"
              aria-pressed={editing}
              onClick={() => setEditing(!editing)}
            >
              <Icon name={editing ? "check" : "edit"} />
              {editing ? "Done" : "Edit"}
            </button>
          )}
        </div>
      </div>
      {selected && editing && (
        <div className="collection-edit-actions">
          <ActionDialog label="Rename collection" icon="edit" disabled={disabled}>
            {(close) => (
              <CollectionForm model={model} run={run} close={close} selected={selected} />
            )}
          </ActionDialog>
          <button
            className="danger"
            disabled={disabled}
            onClick={() =>
              void run(async () => {
                if (
                  await confirm(
                    `${selected.name} will be deleted. Your media files will be kept.`,
                    "Delete collection",
                  )
                ) {
                  await model.delete();
                  setEditing(false);
                  showList("collections");
                }
              })
            }
          >
            Delete collection
          </button>
        </div>
      )}
      {!selected && mode === "collections" ? (
        <>
          <ul className="collection-grid" aria-label="Collections">
            {state.collections.map((collection) => (
              <CollectionCard
                key={collection.id}
                collection={collection}
                disabled={disabled}
                onOpen={() => void run(() => model.select(collection.id))}
                onRename={() => setRenaming(collection)}
                onDelete={() =>
                  void run(async () => {
                    if (
                      await confirm(
                        `${collection.name} will be deleted. Your media files will be kept.`,
                        "Delete collection",
                      )
                    )
                      await model.delete(collection);
                  })
                }
              />
            ))}
          </ul>
          {!disabled && !state.collections.length && (
            <div className="empty-state">
              <Icon name="collections" />
              <h2>{state.libraries.length ? "No collections yet" : "No libraries available"}</h2>
            </div>
          )}
          {state.collectionCursor && (
            <button disabled={disabled} onClick={() => void run(() => model.more("collections"))}>
              More collections
            </button>
          )}
        </>
      ) : !selected ? (
        <Watchlist api={api} model={model} run={run} open={open} />
      ) : (
        <>
          <ul className="media-grid" aria-label="Collection entries">
            {entries.map((entry, index) => {
              const target = watchlistTarget(entry.choice.target);
              return (
                <MediaPoster
                  key={entry.id}
                  api={api}
                  id={entry.choice.target.id}
                  title={entry.choice.title}
                  label={collectionChoiceLabel(entry.choice)}
                  artwork={entry.choice.artwork}
                  icon={collectionChoiceIcon(entry.choice)}
                  square={collectionChoiceIcon(entry.choice) === "music"}
                  unavailable={!entry.choice.available}
                  disabled={
                    disabled || (entry.choice.target.type === "item" && !entry.choice.available)
                  }
                  onOpen={() => void run(() => open(entry.choice))}
                  actions={
                    editing
                      ? undefined
                      : () => [
                          ...(target
                            ? [
                                {
                                  label: entry.choice.watchlisted
                                    ? "Remove from watchlist"
                                    : "Add to watchlist",
                                  icon: "watchlist" as const,
                                  onSelect: () =>
                                    void run(() => model.watch(target, !entry.choice.watchlisted)),
                                },
                              ]
                            : []),
                          {
                            label: "Remove from collection",
                            icon: "close",
                            onSelect: () =>
                              void run(() => model.edit({ type: "remove", entryId: entry.id })),
                          },
                        ]
                  }
                >
                  {editing && (
                    <div className="saved-entry-edit">
                      <button
                        className="icon-button"
                        aria-label={`Move ${entry.choice.title} up`}
                        disabled={disabled || index === 0}
                        onClick={() =>
                          void run(() =>
                            model.edit({
                              type: "move",
                              entryId: entry.id,
                              beforeId: entries[index - 1]!.id,
                            }),
                          )
                        }
                      >
                        <Icon name="arrowUp" />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Move ${entry.choice.title} down`}
                        disabled={disabled || index + 1 >= entries.length}
                        onClick={() =>
                          void run(() =>
                            model.edit({
                              type: "move",
                              entryId: entries[index + 1]!.id,
                              beforeId: entry.id,
                            }),
                          )
                        }
                      >
                        <Icon name="arrowDown" />
                      </button>
                      <button
                        className="icon-button"
                        aria-label={`Remove ${entry.choice.title}`}
                        disabled={disabled}
                        onClick={() =>
                          void run(() => model.edit({ type: "remove", entryId: entry.id }))
                        }
                      >
                        <Icon name="close" />
                      </button>
                    </div>
                  )}
                </MediaPoster>
              );
            })}
          </ul>
          {!disabled && !entries.length && (
            <div className="empty-state">
              <Icon name="collections" />
              <h2>No items yet</h2>
            </div>
          )}
          {state.entryCursor && (
            <button disabled={disabled} onClick={() => void run(() => model.more("entries"))}>
              More items
            </button>
          )}
        </>
      )}
      {renaming && (
        <Modal title="Rename collection" onClose={() => setRenaming(null)}>
          <CollectionForm
            model={model}
            run={run}
            close={() => setRenaming(null)}
            selected={renaming}
          />
        </Modal>
      )}
      {state.loading && (mode === "collections" || state.watchlist.length > 0) && (
        <SectionSpinner label="Loading saved items" />
      )}
    </section>
  );
}
