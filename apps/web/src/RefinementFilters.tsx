import type { ReactNode } from "react";
import type { MovieSort, SortOrder, WatchStatus } from "@foxytail/contracts";
import {
  addedWithinDays,
  ratingSourceChoices,
  ratingThresholds,
  runtimeLabels,
  sortedByMatch,
  titleSortChoices,
  titleSorts,
  type TitleRefinement,
} from "@foxytail/features";
import { MultiValueFilter } from "./MultiValueFilter";
import { FilterSelect, FilterToggle } from "./TitleFilters";

type Refinable = TitleRefinement & {
  genres: readonly string[];
  status: WatchStatus | "";
  resolution: number | null;
};

export const quickRating = 7.5;
export const quickAddedDays = 30;

export function titleSortMenu(
  ordering: { sort: MovieSort; order: SortOrder },
  query: string,
  apply: (change: { sort?: MovieSort; order?: SortOrder }) => void,
) {
  const { sort, order } = ordering;
  return {
    value: sort,
    options: Object.fromEntries(
      Object.entries(titleSortChoices(ordering, query)).map(([id, { label }]) => [id, label]),
    ),
    onChange: (next: string) =>
      apply({ sort: next as MovieSort, order: titleSorts[next as MovieSort].order }),
    direction: sortedByMatch(ordering, query)
      ? undefined
      : {
          value: order,
          labels: titleSorts[sort].directions,
          onChange: (next: SortOrder) => apply({ order: next }),
        },
  };
}

export function QuickFilters({
  filters,
  fourK,
  apply,
}: {
  filters: Refinable;
  fourK: boolean;
  apply: (change: Partial<Refinable>) => void;
}) {
  return (
    <>
      <FilterToggle
        label="Unwatched"
        icon="eye"
        pressed={filters.status === "unwatched"}
        onChange={(pressed) => apply({ status: pressed ? "unwatched" : "" })}
      />
      <FilterToggle
        label="Favorites"
        icon="heart"
        pressed={filters.favorites}
        onChange={(favorites) => apply({ favorites })}
      />
      <FilterToggle
        label="Highly rated"
        icon="favorite"
        pressed={filters.ratingMin === quickRating}
        onChange={(pressed) => apply({ ratingMin: pressed ? quickRating : null })}
      />
      <FilterToggle
        label="Recently added"
        icon="clock"
        pressed={filters.addedDays === quickAddedDays}
        onChange={(pressed) => apply({ addedDays: pressed ? quickAddedDays : null })}
      />
      {(fourK || filters.resolution === 2160) && (
        <FilterToggle
          label="4K"
          icon="sparkles"
          pressed={filters.resolution === 2160}
          onChange={(pressed) => apply({ resolution: pressed ? 2160 : null })}
        />
      )}
    </>
  );
}

export function RefinementFilters({
  filters,
  genres,
  unit,
  apply,
  children,
}: {
  filters: Refinable;
  genres: readonly string[];
  unit: "movie" | "episode";
  apply: (change: Partial<Refinable>) => void;
  children?: ReactNode;
}) {
  return (
    <>
      {filters.genres.length > 1 && (
        <FilterSelect
          label="Genre match"
          value={filters.anyGenre ? "any" : "all"}
          options={[
            ["all", "All selected genres"],
            ["any", "Any selected genre"],
          ]}
          onChange={(match) => apply({ anyGenre: match === "any" })}
        />
      )}
      <MultiValueFilter
        label="Exclude genres"
        values={filters.excludedGenres}
        options={genres}
        onChange={(excludedGenres) => apply({ excludedGenres })}
        noun="excluded genre"
        chipLabel={(genre) => `Not ${genre}`}
      />
      <FilterSelect
        label="Rating"
        value={filters.ratingMin === null ? "" : String(filters.ratingMin)}
        options={[
          ["", "Any rating"],
          ...ratingThresholds.map((rating) => [String(rating), `${rating}+`] as const),
        ]}
        onChange={(rating) => apply({ ratingMin: rating ? Number(rating) : null })}
        quick={[String(quickRating)]}
      />
      <FilterSelect
        label="Rated by"
        value={filters.ratingSource}
        options={ratingSourceChoices}
        onChange={(ratingSource) =>
          apply({ ratingSource: ratingSource as TitleRefinement["ratingSource"] })
        }
      />
      <FilterSelect
        label="Length"
        value={filters.runtime}
        options={[["", "Any length"], ...Object.entries(runtimeLabels[unit])]}
        onChange={(runtime) => apply({ runtime: runtime as Refinable["runtime"] })}
      />
      <FilterSelect
        label="Added"
        value={filters.addedDays === null ? "" : String(filters.addedDays)}
        options={[["", "Added any time"], ...Object.entries(addedWithinDays)]}
        onChange={(days) => apply({ addedDays: days ? Number(days) : null })}
        quick={[String(quickAddedDays)]}
      />
      {children}
    </>
  );
}
