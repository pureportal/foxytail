import { useEffect, useMemo, useState, useSyncExternalStore, type CSSProperties } from "react";
import type { Api } from "@foxytail/sdk";
import type { CollectionChoice } from "@foxytail/contracts";
import { Collections as Model } from "@foxytail/features";
import { useConfirm } from "./Confirmation";
import { ActionDialog } from "./ActionDialog";
import { CollectionForm, CollectionPicker } from "./CollectionForms";
import { Icon } from "./Icon";
import { Spinner } from "./Spinner";
import "./collections.css";
import { TabIndicator } from "./TabIndicator";
import { useBrowsingChoice } from "./useBrowsingPreferences";

function coverHue(name: string) {
  return Array.from(name).reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) % 360,
    7,
  );
}

export function Collections({
  api,
  run,
  open,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (choice: CollectionChoice) => Promise<void>;
}) {
  const confirm = useConfirm();
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [mode, setMode] = useBrowsingChoice(
    api,
    "collections-view",
    ["collections", "watchlist"] as const,
    "collections",
  );
  const [editing, setEditing] = useState(false);
  const disabled = state.busy || state.loading;
  useEffect(() => {
    void run(() => model.refresh());
    return () => model.clear();
  }, [model, run]);
  const selected = mode === "collections" ? state.selected : null;
  const entries = selected ? state.entries : state.watchlist;
  return (
    <section className="collections-page" aria-label="Saved library" aria-busy={state.loading}>
      {selected && (
        <button
          className="media-back button-with-icon"
          disabled={disabled}
          onClick={() => {
            setEditing(false);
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
              onClick={() => setMode("collections")}
            >
              Collections
            </button>
            <button
              aria-current={mode === "watchlist" ? "page" : undefined}
              onClick={() => setMode("watchlist")}
            >
              Watchlist
            </button>
          </nav>
        )}
        <div className="actions">
          {!selected && (
            <>
              {state.libraries.length > 1 && (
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
            <ActionDialog label="Add items" icon="plus" primary disabled={disabled}>
              {() => <CollectionPicker model={model} run={run} watchlist={mode === "watchlist"} />}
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
              <li key={collection.id}>
                <button
                  disabled={disabled}
                  onClick={() => void run(() => model.select(collection.id))}
                >
                  <span
                    className="collection-cover"
                    style={{ "--cover-hue": coverHue(collection.name) } as CSSProperties}
                  >
                    <Icon name="collections" />
                  </span>
                  <strong>{collection.name}</strong>
                  <span>
                    {collection.entry_count} {collection.entry_count === 1 ? "item" : "items"}
                  </span>
                </button>
              </li>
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
      ) : (
        <>
          <ul
            className="saved-entries"
            aria-label={selected ? "Collection entries" : "Watchlist entries"}
          >
            {entries.map((entry, index) => (
              <li key={entry.id}>
                <Icon
                  name={
                    entry.choice.kind === "music"
                      ? "music"
                      : entry.choice.target.type === "series"
                        ? "series"
                        : "movies"
                  }
                />
                <button
                  className="saved-entry-title"
                  disabled={
                    disabled || (entry.choice.target.type === "item" && !entry.choice.available)
                  }
                  onClick={() => void run(() => open(entry.choice))}
                >
                  {entry.choice.title}
                </button>
                {!entry.choice.available && <span className="muted">Unavailable</span>}
                {selected && editing && (
                  <>
                    <button
                      className="icon-button"
                      aria-label={`Move ${entry.choice.title} up`}
                      disabled={disabled || index === 0}
                      onClick={() =>
                        void run(() =>
                          model.edit({
                            type: "move",
                            entry_id: entry.id,
                            before_id: entries[index - 1]!.id,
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
                            entry_id: entries[index + 1]!.id,
                            before_id: entry.id,
                          }),
                        )
                      }
                    >
                      <Icon name="arrowDown" />
                    </button>
                  </>
                )}
                {(!selected || editing) && (
                  <button
                    className="icon-button"
                    aria-label={`Remove ${entry.choice.title}`}
                    disabled={disabled}
                    onClick={() =>
                      void run(() =>
                        selected
                          ? model.edit({ type: "remove", entry_id: entry.id })
                          : model.watch(entry.choice, false),
                      )
                    }
                  >
                    <Icon name="close" />
                  </button>
                )}
                {selected && !editing && entry.choice.kind !== "music" && (
                  <button
                    className="icon-button"
                    aria-label={
                      entry.choice.watchlisted ? "Remove from watchlist" : "Add to watchlist"
                    }
                    aria-pressed={entry.choice.watchlisted}
                    disabled={disabled}
                    onClick={() =>
                      void run(() => model.watch(entry.choice, !entry.choice.watchlisted))
                    }
                  >
                    <Icon name={entry.choice.watchlisted ? "check" : "plus"} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {!disabled && !entries.length && (
            <div className="empty-state">
              <Icon name={selected ? "collections" : "movies"} />
              <h2>{selected ? "No items yet" : "Your watchlist is empty"}</h2>
            </div>
          )}
          {(selected ? state.entryCursor : state.watchlistCursor) && (
            <button
              disabled={disabled}
              onClick={() => void run(() => model.more(selected ? "entries" : "watchlist"))}
            >
              More items
            </button>
          )}
        </>
      )}
      {state.loading && <Spinner label="Loading saved items" />}
    </section>
  );
}
