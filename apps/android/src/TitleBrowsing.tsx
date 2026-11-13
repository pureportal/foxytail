import type { ReactNode } from "react";
import { View } from "react-native";
import type { TitleCategory, WatchStatus } from "@foxytail/contracts";
import { relatedTitleLabels, type RelatedTitleFilter } from "@foxytail/features";
import { Choice } from "./Choice";
import { Chip, ChipRow } from "./controls";
import { Tabs } from "./PageHeading";

const categoryOrder: readonly TitleCategory[] = ["standard", "anime"];

type Browsable<Sort extends string> = {
  category: TitleCategory | "";
  status: WatchStatus | "";
  favorites: boolean;
  ratingMin: number | null;
  addedDays: number | null;
  resolution: number | null;
  related: RelatedTitleFilter | null;
  tags: readonly string[];
  sort: Sort;
};

type Toggle<Sort extends string> = {
  label: string;
  pressed: boolean;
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
  disabled: boolean;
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

export function TitleBrowsing<Sort extends string>({
  filters,
  sortLabels,
  fourK,
  disabled,
  apply,
  search,
  actions,
  chips,
}: {
  filters: Browsable<Sort>;
  sortLabels: Record<Sort, string>;
  fourK: boolean;
  disabled: boolean;
  apply: (change: Partial<Browsable<Sort>>) => void;
  search: ReactNode;
  actions?: ReactNode;
  chips?: ReactNode;
}) {
  const unwatched = filters.status === "unwatched";
  const rated = filters.ratingMin === 7.5;
  const recent = filters.addedDays === 30;
  const uhd = filters.resolution === 2160;
  const toggles: Toggle<Sort>[] = [
    { label: "Unwatched", pressed: unwatched, change: { status: unwatched ? "" : "unwatched" } },
    { label: "Favorites", pressed: filters.favorites, change: { favorites: !filters.favorites } },
    { label: "Highly rated", pressed: rated, change: { ratingMin: rated ? null : 7.5 } },
    { label: "Recently added", pressed: recent, change: { addedDays: recent ? null : 30 } },
    ...(fourK || uhd
      ? [{ label: "4K", pressed: uhd, change: { resolution: uhd ? null : 2160 } }]
      : []),
  ];
  const related = filters.related;
  return (
    <View style={{ gap: 4, marginBottom: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        {search}
        <Choice
          icon="sort"
          label="Sort"
          options={(Object.entries(sortLabels) as [Sort, string][]).map(([id, label]) => ({
            id,
            label,
          }))}
          value={filters.sort}
          disabled={disabled}
          change={(sort) => apply({ sort })}
        />
        {actions}
      </View>
      <ChipRow>
        {related && (
          <Chip
            icon="close"
            selected
            title={`${related.role ?? relatedTitleLabels[related.field]}: ${related.value}`}
            label={`Remove ${related.value}`}
            disabled={disabled}
            action={() => apply({ related: null })}
          />
        )}
        {filters.tags.map((tag) => (
          <Chip
            key={tag}
            icon="close"
            selected
            title={tag}
            label={`Remove tag ${tag}`}
            disabled={disabled}
            action={() => apply({ tags: filters.tags.filter((value) => value !== tag) })}
          />
        ))}
        {toggles.map((toggle) => (
          <Chip
            key={toggle.label}
            title={toggle.label}
            selected={toggle.pressed}
            disabled={disabled}
            action={() => apply(toggle.change)}
          />
        ))}
        {chips}
      </ChipRow>
    </View>
  );
}
