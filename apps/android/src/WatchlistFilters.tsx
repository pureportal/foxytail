import { useEffect, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import type { WatchlistSort } from "@foxytail/contracts";
import type { Collections } from "@foxytail/features";
import { Choice } from "./Choice";
import { Chip, SearchField } from "./controls";
import { FilterSheet, FiltersButton, SelectFilter, ToggleFilter } from "./FilterSheet";
import { Tabs } from "./PageHeading";

const kinds = [
  ["", "All"],
  ["movie", "Movies"],
  ["series", "Series"],
] as const;
const sorts: { id: WatchlistSort; label: string }[] = [
  { id: "added", label: "Recently added" },
  { id: "title", label: "Title" },
];

export function WatchlistFilters({
  model,
  run,
}: {
  model: Collections;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const filter = state.watchlistFilter;
  const [query, setQuery] = useState(filter.query);
  const [sheet, setSheet] = useState(false);
  const disabled = state.busy || state.loading;
  const update = (patch: Parameters<Collections["filterWatchlist"]>[0]) =>
    void run(() => model.filterWatchlist(patch));
  useEffect(() => {
    if (query === model.getSnapshot().watchlistFilter.query) return;
    const timer = setTimeout(() => void run(() => model.filterWatchlist({ query })), 400);
    return () => clearTimeout(timer);
  }, [query, model, run]);
  const library = state.libraries.find((entry) => entry.id === state.library);
  const active = (state.library ? 1 : 0) + (filter.available ? 1 : 0);
  return (
    <View style={{ gap: 8, marginBottom: 8 }}>
      <Tabs
        options={kinds}
        value={filter.kind}
        disabled={disabled}
        change={(kind) => update({ kind })}
      />
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <SearchField
          accessibilityLabel="Search watchlist"
          style={{ flex: 1, minWidth: 200, maxWidth: 480 }}
          value={query}
          maxLength={200}
          onChangeText={setQuery}
          returnKeyType="search"
          onSubmitEditing={() => update({ query })}
        />
        <Choice
          icon="sort"
          label="Sort"
          options={sorts}
          value={filter.sort}
          disabled={disabled}
          change={(sort) => update({ sort })}
        />
      </View>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <FiltersButton active={active} disabled={disabled} open={() => setSheet(true)} />
        {library && (
          <Chip
            icon="close"
            selected
            title={library.name}
            label={`Remove ${library.name}`}
            disabled={disabled}
            action={() => update({ library: "" })}
          />
        )}
        {filter.available && (
          <Chip
            icon="close"
            selected
            title="On disk"
            label="Remove On disk"
            disabled={disabled}
            action={() => update({ available: false })}
          />
        )}
      </View>
      {sheet && (
        <FilterSheet
          active={active}
          clear={() => update({ library: "", available: false })}
          close={() => setSheet(false)}
        >
          {(state.libraries.length > 1 || state.library) && (
            <SelectFilter
              label="Library"
              value={state.library}
              options={[
                ["", "All libraries"],
                ...state.libraries.map((entry) => [entry.id, entry.name] as const),
              ]}
              change={(value) => update({ library: value })}
            />
          )}
          <ToggleFilter
            label="On disk"
            value={filter.available}
            change={(available) => update({ available })}
          />
        </FilterSheet>
      )}
    </View>
  );
}
