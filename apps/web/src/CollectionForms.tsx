import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { ChoiceKind, Collection } from "@foxytail/contracts";
import {
  collectionChoiceLabel,
  collectionTargetKey,
  watchlistTarget,
  type Collections,
  collectionChoiceIcon,
} from "@foxytail/features";
import { LoadFailed } from "./LoadFailed";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { MediaPoster } from "./MediaPoster";
import { SearchField } from "./SearchField";
import { TabIndicator } from "./TabIndicator";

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
          if (selected) await model.rename(name, selected);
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

const kindLabels: Record<ChoiceKind, string> = {
  movie: "Movies",
  series: "Series",
  music: "Music",
  book: "Books",
  adult: "Videos",
};

export function CollectionPicker({
  api,
  model,
  run,
  kinds,
  watchlist,
}: Props & { api: Api; kinds: ChoiceKind[]; watchlist: boolean }) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [query, setQuery] = useState(state.query);
  const disabled = state.busy || state.loading;
  const kind = kinds.includes(state.choiceKind) ? state.choiceKind : kinds[0]!;
  useEffect(() => {
    const current = model.getSnapshot();
    if (current.choicesRequested && query === current.query && kind === current.choiceKind) return;
    const timer = setTimeout(
      () => void run(() => model.search(query, kind)),
      current.choicesRequested && kind === current.choiceKind ? 300 : 0,
    );
    return () => clearTimeout(timer);
  }, [query, kind, model, run]);
  return (
    <div className="collection-picker" aria-busy={disabled}>
      {kinds.length > 1 && (
        <nav className="view-tabs category-tabs" aria-label="Type">
          <TabIndicator />
          {kinds.map((value) => (
            <button
              key={value}
              type="button"
              aria-current={value === kind ? "page" : undefined}
              onClick={() => void run(() => model.search(query, value))}
            >
              {kindLabels[value]}
            </button>
          ))}
        </nav>
      )}
      <form
        role="search"
        aria-label="Find titles"
        onSubmit={(event) => {
          event.preventDefault();
          void run(() => model.search(query, kind));
        }}
      >
        <SearchField label="Search titles" value={query} onChange={setQuery} />
      </form>
      {(state.loading || !state.choicesRequested) && !state.choices.length ? (
        <MediaGridSkeleton count={10} square={kind === "music"} />
      ) : (
        <ul className="media-grid" aria-label="Library choices">
          {state.choices.map((choice) => {
            const target = watchlistTarget(choice.target);
            const added = watchlist
              ? choice.watchlisted
              : state.entries.some(
                  (entry) =>
                    collectionTargetKey(entry.choice.target) === collectionTargetKey(choice.target),
                );
            const label = collectionChoiceLabel(choice);
            return (
              <MediaPoster
                key={collectionTargetKey(choice.target)}
                api={api}
                id={choice.target.id}
                title={choice.title}
                label={added ? (watchlist ? `Remove ${label}` : `${label} added`) : `Add ${label}`}
                artwork={choice.artwork}
                icon={collectionChoiceIcon(choice)}
                square={collectionChoiceIcon(choice) === "music"}
                selected={added}
                disabled={disabled || (added && !watchlist)}
                onOpen={() =>
                  void run(() =>
                    watchlist && target
                      ? model.watch(target, !added)
                      : model.edit({ type: "add", target: choice.target }),
                  )
                }
              >
                {choice.year}
              </MediaPoster>
            );
          })}
        </ul>
      )}
      {!disabled && state.choicesRequested && !state.choices.length && state.failed && (
        <LoadFailed retry={() => void run(() => model.search(query, kind))} />
      )}
      {!disabled && state.choicesRequested && !state.choices.length && !state.failed && (
        <div className="empty-state">
          <h2>No matching titles</h2>
        </div>
      )}
      {state.choiceCursor && (
        <button disabled={disabled} onClick={() => void run(() => model.more("choices"))}>
          More titles
        </button>
      )}
    </div>
  );
}
