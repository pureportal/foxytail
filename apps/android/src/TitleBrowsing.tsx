import { ScrollView, View } from "react-native";
import type { TitleCategory, WatchStatus } from "@foxytail/contracts";
import { relatedTitleLabels, type RelatedTitleFilter } from "@foxytail/features";
import { Choice } from "./Choice";
import { Button } from "./controls";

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

export function TitleBrowsing<Sort extends string>({
  filters,
  categories,
  categoryLabels,
  sortLabels,
  fourK,
  disabled,
  apply,
}: {
  filters: Browsable<Sort>;
  categories: readonly TitleCategory[];
  categoryLabels: Record<TitleCategory, string>;
  sortLabels: Record<Sort, string>;
  fourK: boolean;
  disabled: boolean;
  apply: (change: Partial<Browsable<Sort>>) => void;
}) {
  const shown = categoryOrder.filter(
    (category) => category === filters.category || categories.includes(category),
  );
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
    <View>
      {(shown.length > 1 || filters.category) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          <Button
            title="All"
            selected={!filters.category}
            disabled={disabled}
            action={() => apply({ category: "" })}
          />
          {shown.map((category) => (
            <Button
              key={category}
              title={categoryLabels[category]}
              selected={filters.category === category}
              disabled={disabled}
              action={() => apply({ category })}
            />
          ))}
        </View>
      )}
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        <View style={{ flexDirection: "row", alignItems: "center" }}>
          <Choice
            label="Sort"
            options={(Object.entries(sortLabels) as [Sort, string][]).map(([id, label]) => ({
              id,
              label,
            }))}
            value={filters.sort}
            disabled={disabled}
            change={(sort) => apply({ sort })}
          />
          {toggles.map((toggle) => (
            <Button
              key={toggle.label}
              title={toggle.label}
              selected={toggle.pressed}
              disabled={disabled}
              action={() => apply(toggle.change)}
            />
          ))}
        </View>
      </ScrollView>
      {(related || filters.tags.length > 0) && (
        <View style={{ flexDirection: "row", flexWrap: "wrap" }}>
          {related && (
            <Button
              icon="close"
              title={`${related.role ?? relatedTitleLabels[related.field]}: ${related.value}`}
              label={`Remove ${related.value}`}
              disabled={disabled}
              action={() => apply({ related: null })}
            />
          )}
          {filters.tags.map((tag) => (
            <Button
              key={tag}
              icon="close"
              title={tag}
              label={`Remove tag ${tag}`}
              disabled={disabled}
              action={() => apply({ tags: filters.tags.filter((value) => value !== tag) })}
            />
          ))}
        </View>
      )}
    </View>
  );
}
