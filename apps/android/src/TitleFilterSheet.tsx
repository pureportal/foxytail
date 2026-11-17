import type { WatchStatus } from "@foxytail/contracts";
import {
  addedWithinDays,
  decades,
  ratingSourceChoices,
  ratingThresholds,
  resolutionLabel,
  runtimeLabels,
  watchStatusLabels,
  type TitleRefinement,
} from "@foxytail/features";
import type { ReactNode } from "react";
import { FilterSheet, MultiFilter, SelectFilter, ToggleFilter } from "./FilterSheet";

export type RefinableTitles = TitleRefinement & {
  genres: readonly string[];
  tags: readonly string[];
  status: WatchStatus | "";
  available: boolean;
  resolution: number | null;
  decade?: number | null;
};

export type TitleFacets = {
  genres: readonly string[];
  tags: readonly string[];
  resolutions: readonly number[];
  unavailable: boolean;
  years?: readonly number[];
};

export type TitleUnit = "movie" | "episode";

export function TitleFilterSheet({
  filters,
  facets,
  unit,
  active,
  apply,
  clear,
  close,
  library,
}: {
  filters: RefinableTitles;
  facets: TitleFacets;
  unit: TitleUnit;
  active: number;
  apply: (change: Partial<RefinableTitles>) => void;
  clear: () => void;
  close: () => void;
  library?: ReactNode;
}) {
  const years = facets.years ?? [];
  const decade = filters.decade ?? null;
  const resolutions =
    filters.resolution !== null && !facets.resolutions.includes(filters.resolution)
      ? [filters.resolution, ...facets.resolutions]
      : facets.resolutions;
  return (
    <FilterSheet active={active} clear={clear} close={close}>
      <MultiFilter
        label="Genres"
        values={filters.genres}
        options={facets.genres}
        change={(genres) => apply({ genres })}
      />
      {filters.genres.length > 1 && (
        <SelectFilter
          label="Genre match"
          value={filters.anyGenre ? "any" : "all"}
          options={[
            ["all", "All selected genres"],
            ["any", "Any selected genre"],
          ]}
          change={(match) => apply({ anyGenre: match === "any" })}
        />
      )}
      <MultiFilter
        label="Exclude genres"
        values={filters.excludedGenres}
        options={facets.genres}
        change={(excludedGenres) => apply({ excludedGenres })}
      />
      {"decade" in filters && years.length > 0 && (
        <SelectFilter
          label="Decade"
          value={decade === null ? "" : String(decade)}
          options={[
            ["", "All years"],
            ...decades(decade === null ? years : [...years, decade]).map(
              (entry) => [String(entry), `${entry}s`] as const,
            ),
          ]}
          change={(value) => apply({ decade: value ? Number(value) : null })}
        />
      )}
      <SelectFilter<WatchStatus | "">
        label="Status"
        value={filters.status}
        options={[
          ["", "Any status"],
          ...(Object.entries(watchStatusLabels) as [WatchStatus, string][]),
        ]}
        change={(status) => apply({ status })}
      />
      {library}
      <SelectFilter
        label="Rating"
        value={filters.ratingMin === null ? "" : String(filters.ratingMin)}
        options={[
          ["", "Any rating"],
          ...ratingThresholds.map((rating) => [String(rating), `${rating}+`] as const),
        ]}
        change={(rating) => apply({ ratingMin: rating ? Number(rating) : null })}
      />
      {filters.ratingMin !== null && (
        <SelectFilter
          label="Rated by"
          value={filters.ratingSource}
          options={ratingSourceChoices}
          change={(ratingSource) => apply({ ratingSource })}
        />
      )}
      <SelectFilter<TitleRefinement["runtime"]>
        label="Length"
        value={filters.runtime}
        options={[
          ["", "Any length"],
          ...(Object.entries(runtimeLabels[unit]) as [TitleRefinement["runtime"], string][]),
        ]}
        change={(runtime) => apply({ runtime })}
      />
      <SelectFilter
        label="Added"
        value={filters.addedDays === null ? "" : String(filters.addedDays)}
        options={[["", "Added any time"], ...Object.entries(addedWithinDays)]}
        change={(days) => apply({ addedDays: days ? Number(days) : null })}
      />
      <MultiFilter
        label="Tags"
        values={filters.tags}
        options={facets.tags}
        change={(tags) => apply({ tags })}
        allowCustom
      />
      {(resolutions.length > 1 || filters.resolution !== null) && (
        <SelectFilter
          label="Resolution"
          value={filters.resolution === null ? "" : String(filters.resolution)}
          options={[
            ["", "Any resolution"],
            ...resolutions.map((entry) => [String(entry), resolutionLabel(entry)] as const),
          ]}
          change={(value) => apply({ resolution: value ? Number(value) : null })}
        />
      )}
      {(facets.unavailable || filters.available) && (
        <ToggleFilter
          label="On disk"
          value={filters.available}
          change={(available) => apply({ available })}
        />
      )}
    </FilterSheet>
  );
}
