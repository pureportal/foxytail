import { useRef, useState, useSyncExternalStore } from "react";
import type { Collection } from "@foxytail/contracts";
import { collectionChoiceLabel, collectionTargetKey, type Collections } from "@foxytail/features";
import { Icon } from "./Icon";
import { SearchField } from "./SearchField";

type Props = { model: Collections; run: (work: () => Promise<void>) => Promise<void> };

export function CollectionForm({
  model,
  run,
  close,
  selected,
}: Props & { close: () => void; selected?: Collection }) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const initialLibrary = useRef(
    state.library || (state.libraries.length === 1 ? state.libraries[0]!.id : ""),
  );
  const [library, setLibrary] = useState(initialLibrary.current);
  const [name, setName] = useState(selected?.name ?? "");
  const disabled = state.busy || state.loading;
  return (
    <form
      aria-label={selected ? "Rename collection" : "Create collection"}
      aria-busy={disabled}
      data-unsaved={
        name !== (selected?.name ?? "") || library !== initialLibrary.current || undefined
      }
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled || !name.trim()) return;
        void run(async () => {
          if (selected) await model.rename(name);
          else await model.create(name, library);
          close();
        });
      }}
    >
      <label>
        Name
        <input
          autoFocus
          required
          maxLength={120}
          value={name}
          disabled={disabled}
          onChange={(event) => setName(event.target.value)}
        />
      </label>
      {!selected && (
        <label>
          Library
          <select
            required
            value={library}
            disabled={disabled}
            onChange={(event) => setLibrary(event.target.value)}
          >
            <option value="" disabled>
              Choose library
            </option>
            {state.libraries.map((library) => (
              <option key={library.id} value={library.id}>
                {library.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="form-actions">
        <button className="primary" disabled={disabled || !name.trim() || (!selected && !library)}>
          {selected ? "Save changes" : "Create collection"}
        </button>
      </div>
    </form>
  );
}

export function CollectionPicker({ model, run, watchlist }: Props & { watchlist: boolean }) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [query, setQuery] = useState(state.query);
  const disabled = state.busy || state.loading;
  return (
    <div aria-busy={disabled}>
      <form
        className="media-search"
        role="search"
        aria-label="Find items"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => model.search(query));
        }}
      >
        <SearchField
          label="Find items"
          value={query}
          onChange={setQuery}
          onClear={() => void run(() => model.search(""))}
        />
        <button className="media-search-submit" aria-label="Search items" disabled={disabled}>
          <Icon name="search" />
        </button>
      </form>
      <ul className="saved-entries" aria-label="Library choices">
        {state.choices
          .filter((choice) => !watchlist || choice.kind !== "music")
          .map((choice) => {
            const added = watchlist
              ? choice.watchlisted
              : state.entries.some(
                  (entry) =>
                    collectionTargetKey(entry.choice.target) === collectionTargetKey(choice.target),
                );
            const label = state.choices.some(
              (other) => other !== choice && other.title === choice.title,
            )
              ? collectionChoiceLabel(choice)
              : choice.title;
            return (
              <li key={collectionTargetKey(choice.target)}>
                <span className="saved-choice-title">{label}</span>
                <button
                  className="icon-button"
                  aria-label={added ? `${label} added` : `Add ${label}`}
                  disabled={disabled || added}
                  onClick={() =>
                    void run(() =>
                      watchlist
                        ? model.watch(choice, true)
                        : model.edit({ type: "add", target: choice.target }),
                    )
                  }
                >
                  <Icon name={added ? "check" : "plus"} />
                </button>
              </li>
            );
          })}
      </ul>
      {!disabled && !state.choices.length && <p className="muted">No matching items</p>}
      {state.choiceCursor && (
        <button disabled={disabled} onClick={() => void run(() => model.more("choices"))}>
          More items
        </button>
      )}
    </div>
  );
}
