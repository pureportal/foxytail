import { useState, type ReactNode } from "react";
import { Platform, View } from "react-native";
import type { SortOrder, TitleCategory } from "@foxytail/contracts";
import {
  addedWithinDays,
  languageName,
  relatedTitleLabels,
  resolutionLabel,
  runtimeLabels,
  watchStatusLabels,
  type RelatedTitleFilter,
  type SortChoice,
} from "@foxytail/features";
import { Choice } from "./Choice";
import { Chip, ChipRow, IconButton } from "./controls";
import { FiltersButton } from "./FilterSheet";
import { Tabs } from "./PageHeading";
import {
  TitleFilterSheet,
  type RefinableTitles,
  type TitleFacets,
  type TitleUnit,
} from "./TitleFilterSheet";

const categoryOrder: readonly TitleCategory[] = ["standard", "anime"];
const quickRating = 7.5;
const quickAddedDays = 30;
const quickResolution = 2160;

type Browsable<Sort extends string> = RefinableTitles & {
  category: TitleCategory | "";
  related: RelatedTitleFilter | null;
  sort: Sort;
  order: SortOrder;
};

type Selection<Sort extends string> = {
  key: string;
  label: string;
  change: Partial<Browsable<Sort>>;
};

export function CategoryTabs({
  value,
  categories,
  labels,
  disabled,
  change,
}: {
  value: TitleCategory | "";
  categories: readonly TitleCategory[];
  labels: Record<TitleCategory, string>;
  disabled?: boolean;
  change: (category: TitleCategory | "") => void;
}) {
  const shown = categoryOrder.filter(
    (category) => category === value || categories.includes(category),
  );
  if (shown.length < 2 && !value) return null;
  return (
    <Tabs
      options={[["", "All"], ...shown.map((category) => [category, labels[category]] as const)]}
      value={value}
      disabled={disabled}
      change={change}
    />
  );
}

function relatedLabel(related: RelatedTitleFilter) {
  const value =
    related.field === "original_language"
      ? languageName(related.value) || related.value
      : related.value;
  return `${related.role ?? relatedTitleLabels[related.field]}: ${value}`;
}

function selections<Sort extends string>(
  filters: Browsable<Sort>,
  unit: TitleUnit,
): Selection<Sort>[] {
  const without = (values: readonly string[], value: string) =>
    values.filter((entry) => entry.toLowerCase() !== value.toLowerCase());
  const decade = filters.decade ?? null;
  return [
    ...(filters.related
      ? [{ key: "related", label: relatedLabel(filters.related), change: { related: null } }]
      : []),
    ...filters.genres.map((genre) => ({
      key: `genre:${genre}`,
      label: genre,
      change: { genres: without(filters.genres, genre) },
    })),
    ...filters.excludedGenres.map((genre) => ({
      key: `excluded:${genre}`,
      label: `Not ${genre}`,
      change: { excludedGenres: without(filters.excludedGenres, genre) },
    })),
    ...filters.tags.map((tag) => ({
      key: `tag:${tag}`,
      label: tag,
      change: { tags: without(filters.tags, tag) },
    })),
    ...(decade !== null ? [{ key: "decade", label: `${decade}s`, change: { decade: null } }] : []),
    ...(filters.status && filters.status !== "unwatched"
      ? [
          {
            key: "status",
            label: watchStatusLabels[filters.status],
            change: { status: "" as const },
          },
        ]
      : []),
    ...(filters.ratingMin !== null && filters.ratingMin !== quickRating
      ? [{ key: "rating", label: `Rating ${filters.ratingMin}+`, change: { ratingMin: null } }]
      : []),
    ...(filters.runtime
      ? [
          {
            key: "runtime",
            label: runtimeLabels[unit][filters.runtime],
            change: { runtime: "" as const },
          },
        ]
      : []),
    ...(filters.addedDays !== null && filters.addedDays !== quickAddedDays
      ? [
          {
            key: "added",
            label: addedWithinDays[filters.addedDays] ?? `${filters.addedDays} days`,
            change: { addedDays: null },
          },
        ]
      : []),
    ...(filters.resolution !== null && filters.resolution !== quickResolution
      ? [
          {
            key: "resolution",
            label: resolutionLabel(filters.resolution),
            change: { resolution: null },
          },
        ]
      : []),
    ...(filters.available
      ? [{ key: "available", label: "On disk", change: { available: false } }]
      : []),
  ];
}

function FilterRow({ children }: { children: ReactNode }) {
  if (Platform.isTV) return <ChipRow>{children}</ChipRow>;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      {children}
    </View>
  );
}

export function TitleBrowsing<Sort extends string>({
  filters,
  facets,
  unit,
  sorts,
  active,
  disabled,
  apply,
  clear,
  search,
  actions,
  library,
}: {
  filters: Browsable<Sort>;
  facets: TitleFacets;
  unit: TitleUnit;
  sorts: Record<Sort, SortChoice>;
  active: number;
  disabled?: boolean;
  apply: (change: Partial<Browsable<Sort>>) => void;
  clear: () => void;
  search: ReactNode;
  actions?: ReactNode;
  library?: ReactNode;
}) {
  const [sheet, setSheet] = useState(false);
  const unwatched = filters.status === "unwatched";
  const rated = filters.ratingMin === quickRating;
  const recent = filters.addedDays === quickAddedDays;
  const uhd = filters.resolution === quickResolution;
  const toggles: (Selection<Sort> & { pressed: boolean })[] = [
    {
      key: "unwatched",
      label: "Unwatched",
      pressed: unwatched,
      change: { status: unwatched ? "" : "unwatched" },
    },
    {
      key: "favorites",
      label: "Favorites",
      pressed: filters.favorites,
      change: { favorites: !filters.favorites },
    },
    {
      key: "rated",
      label: "Highly rated",
      pressed: rated,
      change: { ratingMin: rated ? null : quickRating },
    },
    {
      key: "recent",
      label: "Recently added",
      pressed: recent,
      change: { addedDays: recent ? null : quickAddedDays },
    },
    ...(facets.resolutions.includes(quickResolution) || uhd
      ? [
          {
            key: "uhd",
            label: "4K",
            pressed: uhd,
            change: { resolution: uhd ? null : quickResolution },
          },
        ]
      : []),
  ];
  return (
    <View style={{ gap: 4, marginBottom: 8 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        {search}
        <Choice
          icon="sort"
          label="Sort"
          options={(Object.entries(sorts) as [Sort, SortChoice][]).map(([id, choice]) => ({
            id,
            label: choice.label,
          }))}
          value={filters.sort}
          disabled={disabled}
          change={(sort) => apply({ sort, order: sorts[sort].order })}
        />
        <IconButton
          icon={filters.order === "asc" ? "arrowUp" : "arrowDown"}
          label={sorts[filters.sort].directions[filters.order]}
          disabled={disabled}
          action={() => apply({ order: filters.order === "asc" ? "desc" : "asc" })}
        />
        {actions}
      </View>
      <FilterRow>
        <FiltersButton active={active} disabled={disabled} open={() => setSheet(true)} />
        {selections(filters, unit).map((selection) => (
          <Chip
            key={selection.key}
            icon="close"
            selected
            title={selection.label}
            label={`Remove ${selection.label}`}
            disabled={disabled}
            action={() => apply(selection.change)}
          />
        ))}
        {toggles.map((toggle) => (
          <Chip
            key={toggle.key}
            icon={toggle.pressed ? "check" : undefined}
            title={toggle.label}
            selected={toggle.pressed}
            disabled={disabled}
            action={() => apply(toggle.change)}
          />
        ))}
        {active > 0 && <Chip title="Clear all" disabled={disabled} action={clear} />}
      </FilterRow>
      {sheet && (
        <TitleFilterSheet
          filters={filters}
          facets={facets}
          unit={unit}
          active={active}
          apply={apply}
          clear={clear}
          close={() => setSheet(false)}
          library={library}
        />
      )}
    </View>
  );
}
