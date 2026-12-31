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
  collectionHue,
  watchlistTarget,
  collectionChoiceIcon,
} from "@foxytail/features";
import { useConfirm } from "./Confirmation";
import { ActionDialog } from "./ActionDialog";
import { CollectionForm, CollectionPicker } from "./CollectionForms";
import { useContextMenu } from "./ContextMenu";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { LoadFailed } from "./LoadFailed";
import { Modal } from "./Modal";
import { MediaPoster } from "./MediaPoster";
import { PageSpinner, SectionSpinner } from "./Spinner";
import { StableLabel } from "./StableLabel";
import "./collections.css";
import { TabIndicator } from "./TabIndicator";
import { Watchlist } from "./Watchlist";
import type { ReturnTo } from "./routes";
import { useBrowsingChoice } from "./useBrowsingPreferences";
import { useCatalogFocus } from "./useCatalogFocus";
import { useDetailScroll } from "./useDetailScroll";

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
    <li data-media-id={collection.id}>
      <button disabled={disabled} onClick={onOpen} {...context.triggerProps}>
        <span
          className="collection-cover"
          style={{ "--cover-hue": collectionHue(collection.name) } as CSSProperties}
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
  onDetail,
  back,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (choice: CollectionChoice) => Promise<void>;
  opened: string | null;
  onDetail: (detail: string | null, replace?: boolean) => void;
  back: ReturnTo;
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
    if (opened) onDetail(null, true);
  };
  const [editing, setEditing] = useState(false);
  const [renaming, setRenaming] = useState<Collection | null>(null);
  const disabled = state.busy || state.loading;
  const loadedModel = useRef<Model | null>(null);
  const returning = useRef(false);
  useEffect(() => {
    returning.current = loadedModel.current === model;
  }, [model]);
  useEffect(() => {
    const reload = returning.current;
    const first = loadedModel.current !== model;
    returning.current = false;
    loadedModel.current = model;
    if (!reload) setEditing(false);
    let disposed = false;
    void run(async () => {
      if (first) await model.refresh();
      else if (reload) await model.reloadWatchlist();
      if (disposed || (!linked && !model.getSnapshot().selected)) return;
      try {
        await model.select(linked ?? "");
      } catch (error) {
        if (!disposed) onDetail(null, true);
        throw error;
      }
    });
    return () => {
      disposed = true;
    };
  }, [model, run, linked]);
  const selected = linked && state.selected?.id === linked ? state.selected : null;
  const keepScroll = useDetailScroll(linked);
  const { list } = useCatalogFocus(linked ?? undefined);
  const entries = state.entries;
  const kinds: ChoiceKind[] = selected
    ? collectionChoiceKinds(state.libraries.find((library) => library.id === selected.libraryId))
    : ["movie", "series"];
  if (linked && !selected) return <PageSpinner label="Loading collection" />;
  return (
    <section className="collections-page" aria-label="Saved library" aria-busy={state.loading}>
      {selected && (
        <button
          className="media-back button-with-icon"
          disabled={disabled}
          onClick={() => {
            setMode("collections");
            back.action();
          }}
        >
          <Icon name="back" />
          {back.label}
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
              steady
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
          ) : (
            <ActionDialog
              label="Create collection"
              icon="plus"
              primary
              disabled={disabled || !state.libraries.length}
            >
              {(close) => (
                <CollectionForm
                  model={model}
                  run={run}
                  close={() => {
                    close();
                    const created = model.getSnapshot().selected;
                    if (created) onDetail(created.id);
                  }}
                />
              )}
            </ActionDialog>
          )}
          {selected && (
            <button
              className="button-with-icon"
              aria-pressed={editing}
              onClick={() => setEditing(!editing)}
            >
              <Icon name={editing ? "check" : "edit"} />
              <StableLabel value={editing ? "Done" : "Edit"} options={["Edit", "Done"]} />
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
                  setMode("collections");
                  back.action();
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
          <ul ref={list} className="collection-grid" aria-label="Collections">
            {state.collections.map((collection) => (
              <CollectionCard
                key={collection.id}
                collection={collection}
                disabled={state.busy}
                onOpen={() => {
                  keepScroll();
                  onDetail(collection.id);
                }}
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
          {!disabled && !state.collections.length && state.failed && (
            <LoadFailed retry={() => void run(() => model.refresh())} />
          )}
          {!disabled && !state.collections.length && !state.failed && (
            <div className="empty-state">
              <Icon name="collections" />
              <h2>{state.libraries.length ? "No collections yet" : "No libraries available"}</h2>
            </div>
          )}
          {state.collectionCursor && (
            <InfiniteScroll
              cursor={state.collectionCursor}
              loading={disabled}
              label="Loading more collections"
              onMore={() => void run(() => model.more("collections"))}
            />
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
                    state.busy || (entry.choice.target.type === "item" && !entry.choice.available)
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
            <InfiniteScroll
              cursor={state.entryCursor}
              loading={disabled}
              label="Loading more titles"
              onMore={() => void run(() => model.more("entries"))}
            />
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
      {state.loading &&
        !linked &&
        (mode === "collections"
          ? !state.collectionCursor
          : state.watchlist.length > 0 && !state.watchlistCursor) && (
          <SectionSpinner label="Loading saved items" />
        )}
    </section>
  );
}
