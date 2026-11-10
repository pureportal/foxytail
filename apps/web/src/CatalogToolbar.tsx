import type { Library, CatalogSection, CatalogSort } from "@foxytail/contracts";
import { catalogSectionLabels, catalogSortLabels } from "@foxytail/features";
import { Spinner } from "./Spinner";
import { Icon } from "./Icon";
import { FilterSelect, TitleFilters } from "./TitleFilters";

export type CatalogView = "all" | "unwatched" | "continue" | "favorites";

export function groupsTitles(view: CatalogView) {
  return view === "all" || view === "unwatched";
}

const viewLabels = [
  ["all", "All items"],
  ["unwatched", "Unwatched"],
  ["continue", "In progress"],
  ["favorites", "Favorites"],
] as const;

export function CatalogToolbar({
  libraries,
  query,
  library,
  view,
  section,
  sort,
  loading,
  onQuery,
  onLibrary,
  onView,
  onSection,
  onSort,
  onRefresh,
  onClear,
}: {
  libraries: Library[];
  query: string;
  library: string;
  view: CatalogView;
  section: CatalogSection | "";
  sort: CatalogSort;
  loading: boolean;
  onQuery: (query: string) => void;
  onLibrary: (library: string) => void;
  onView: (view: CatalogView) => void;
  onSection: (section: CatalogSection | "") => void;
  onSort: (sort: CatalogSort) => void;
  onRefresh: () => void;
  onClear: () => void;
}) {
  const adult = section === "adult" || libraries.some((entry) => entry.protected);
  const sections = (Object.keys(catalogSectionLabels) as CatalogSection[]).filter(
    (value) => value !== "adult" || adult,
  );
  return (
    <TitleFilters
      label="Library"
      searchLabel="Search"
      placeholder="Search"
      query={query}
      onQuery={onQuery}
      onSearch={onRefresh}
      sort={{
        value: sort,
        options: catalogSortLabels,
        onChange: (value) => onSort(value as CatalogSort),
      }}
      active={[section, library, view !== "all"].filter(Boolean).length}
      onClear={onClear}
      actions={
        <button
          type="button"
          className="title-filters-action"
          aria-label="Refresh"
          disabled={loading}
          onClick={onRefresh}
        >
          {loading ? <Spinner /> : <Icon name="refresh" />}
        </button>
      }
    >
      <FilterSelect
        label="View"
        value={view}
        options={viewLabels}
        onChange={(value) => onView(value as CatalogView)}
      />
      <FilterSelect
        label="Type"
        value={section}
        options={[
          ["", "All types"],
          ...sections.map((value) => [value, catalogSectionLabels[value]] as const),
        ]}
        onChange={(value) => onSection(value as CatalogSection | "")}
      />
      {(libraries.length > 0 || library) && (
        <FilterSelect
          label="Library"
          value={library}
          options={[
            ["", "All libraries"],
            ...libraries.map((entry) => [entry.id, entry.name] as const),
          ]}
          onChange={onLibrary}
        />
      )}
    </TitleFilters>
  );
}
