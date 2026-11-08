import { useId, useState, type ReactNode } from "react";
import type { WatchStatus } from "@foxytail/contracts";
import {
  addedWithinDays,
  ratingThresholds,
  runtimeLabels,
  type TitleRefinement,
} from "@foxytail/features";
import { Icon } from "./Icon";
import { MultiValueFilter } from "./MultiValueFilter";
import { FilterSelect, FilterToggle } from "./TitleFilters";

type Refinable = TitleRefinement & {
  genres: readonly string[];
  status: WatchStatus | "";
  resolution: number | null;
};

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
        pressed={filters.status === "unwatched"}
        onChange={(pressed) => apply({ status: pressed ? "unwatched" : "" })}
      />
      <FilterToggle
        label="Favorites"
        pressed={filters.favorites}
        onChange={(favorites) => apply({ favorites })}
      />
      <FilterToggle
        label="Highly rated"
        pressed={filters.ratingMin === 7.5}
        onChange={(pressed) => apply({ ratingMin: pressed ? 7.5 : null })}
      />
      <FilterToggle
        label="Recently added"
        pressed={filters.addedDays === 30}
        onChange={(pressed) => apply({ addedDays: pressed ? 30 : null })}
      />
      {(fourK || filters.resolution === 2160) && (
        <FilterToggle
          label="4K"
          pressed={filters.resolution === 2160}
          onChange={(pressed) => apply({ resolution: pressed ? 2160 : null })}
        />
      )}
    </>
  );
}

export function MoreFilters({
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
  const panel = useId();
  const active = [
    filters.anyGenre,
    filters.excludedGenres.length > 0,
    filters.ratingMin !== null && filters.ratingMin !== 7.5,
    filters.runtime,
    filters.addedDays !== null && filters.addedDays !== 30,
  ].filter(Boolean).length;
  const [open, setOpen] = useState(active > 0);
  return (
    <>
      <button
        type="button"
        className="title-filter-toggle more-filters-toggle"
        aria-expanded={open}
        aria-controls={panel}
        data-active={active > 0 || undefined}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name={open ? "chevronUp" : "chevronDown"} />
        More filters
        {active > 0 && <span className="title-filters-count">{active}</span>}
      </button>
      <div id={panel} className="more-filters" hidden={!open}>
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
        />
        <FilterSelect
          label="Rating"
          value={filters.ratingMin === null ? "" : String(filters.ratingMin)}
          options={[
            ["", "Any rating"],
            ...ratingThresholds.map((rating) => [String(rating), `${rating}+ on TMDB`] as const),
          ]}
          onChange={(rating) => apply({ ratingMin: rating ? Number(rating) : null })}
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
        />
        {children}
      </div>
    </>
  );
}

export function refinementSelections(
  filters: Refinable,
  apply: (change: Partial<Refinable>) => void,
) {
  return filters.excludedGenres.map((value) => ({
    kind: "excluded genre",
    value,
    label: `Not ${value}`,
    onRemove: () =>
      apply({ excludedGenres: filters.excludedGenres.filter((genre) => genre !== value) }),
  }));
}
