import { useEffect, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { CollectionChoice, WatchlistSort } from "@foxytail/contracts";
import {
  collectionChoiceIcon,
  collectionChoiceLabel,
  watchlistTarget,
  type Collections,
} from "@foxytail/features";
import { Icon } from "./Icon";
import { InfiniteScroll } from "./InfiniteScroll";
import { LoadFailed } from "./LoadFailed";
import { MediaPoster } from "./MediaPoster";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { TabIndicator } from "./TabIndicator";
import { FilterSelect, FilterToggle, TitleFilters } from "./TitleFilters";

const kinds = [
  ["", "All"],
  ["movie", "Movies"],
  ["series", "Series"],
] as const;
const sorts = { added: "Recently added", title: "Title" };

export function Watchlist({
  api,
  model,
  run,
  open,
}: {
  api: Api;
  model: Collections;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (choice: CollectionChoice) => Promise<void>;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const filter = state.watchlistFilter;
  const [query, setQuery] = useState(filter.query);
  const disabled = state.busy || state.loading;
  const update = (patch: Parameters<Collections["filterWatchlist"]>[0]) =>
    void run(() => model.filterWatchlist(patch));
  useEffect(() => {
    if (query === model.getSnapshot().watchlistFilter.query) return;
    const timer = setTimeout(() => void run(() => model.filterWatchlist({ query })), 300);
    return () => clearTimeout(timer);
  }, [query, model, run]);
  const filtered = Boolean(filter.kind || filter.query.trim() || filter.available || state.library);
  return (
    <>
      <nav className="view-tabs category-tabs" aria-label="Type">
        <TabIndicator />
        {kinds.map(([kind, label]) => (
          <button
            key={kind}
            type="button"
            aria-current={filter.kind === kind ? "page" : undefined}
            onClick={() => update({ kind })}
          >
            {label}
          </button>
        ))}
      </nav>
      <TitleFilters
        label="Watchlist"
        searchLabel="Search watchlist"
        query={query}
        onQuery={setQuery}
        onSearch={() => update({ query })}
        sort={{
          value: filter.sort,
          options: sorts,
          onChange: (sort) => update({ sort: sort as WatchlistSort }),
        }}
        active={(state.library ? 1 : 0) + (filter.available ? 1 : 0)}
        onClear={() => update({ library: "", available: false })}
      >
        {(state.libraries.length > 1 || state.library) && (
          <FilterSelect
            label="Library"
            value={state.library}
            options={[
              ["", "All libraries"],
              ...state.libraries.map((library) => [library.id, library.name] as const),
            ]}
            onChange={(library) => update({ library })}
          />
        )}
        <FilterToggle
          label="On disk"
          pressed={filter.available}
          onChange={(available) => update({ available })}
        />
      </TitleFilters>
      {state.loading && !state.watchlist.length ? (
        <MediaGridSkeleton />
      ) : (
        <ul className="media-grid" aria-label="Watchlist entries">
          {state.watchlist.map((entry) => {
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
                unavailable={!entry.choice.available}
                disabled={state.busy}
                onOpen={() => void run(() => open(entry.choice))}
                actions={() =>
                  target
                    ? [
                        {
                          label: "Remove from watchlist",
                          icon: "close",
                          onSelect: () => void run(() => model.watch(target, false)),
                        },
                      ]
                    : []
                }
              />
            );
          })}
        </ul>
      )}
      {!disabled && !state.watchlist.length && state.failed && (
        <LoadFailed retry={() => void run(() => model.refresh())} />
      )}
      {!disabled && !state.watchlist.length && !state.failed && (
        <div className="empty-state">
          <Icon name="watchlist" />
          <h2>{filtered ? "No matching titles" : "Your watchlist is empty"}</h2>
        </div>
      )}
      {state.watchlistCursor && (
        <InfiniteScroll
          cursor={state.watchlistCursor}
          loading={disabled}
          label="Loading more titles"
          onMore={() => void run(() => model.more("watchlist"))}
        />
      )}
    </>
  );
}
