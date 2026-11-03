import type { Library } from "@foxytail/contracts";
import { Spinner } from "./Spinner";
import { Icon } from "./Icon";
import { FilterSelect, TitleFilters } from "./TitleFilters";

export type CatalogView = "all" | "continue" | "favorites";

const kindLabels: Record<string, string> = {
  movie: "Movies",
  series: "Series",
  anime: "Anime",
  music: "Music",
  adult: "Protected",
};

const viewLabels = [
  ["all", "All items"],
  ["continue", "In progress"],
  ["favorites", "Favorites"],
] as const;

export function CatalogToolbar({
  libraries,
  query,
  library,
  view,
  kind,
  loading,
  onQuery,
  onLibrary,
  onView,
  onKind,
  onRefresh,
  onClear,
}: {
  libraries: Library[];
  query: string;
  library: string;
  view: CatalogView;
  kind: string;
  loading: boolean;
  onQuery: (query: string) => void;
  onLibrary: (library: string) => void;
  onView: (view: CatalogView) => void;
  onKind: (kind: string) => void;
  onRefresh: () => void;
  onClear: () => void;
}) {
  const kinds = Object.keys(kindLabels).filter(
    (value) => value === kind || libraries.some((entry) => entry.kinds.includes(value)),
  );
  return (
    <TitleFilters
      label="Library"
      searchLabel="Search"
      placeholder="Search library"
      query={query}
      onQuery={onQuery}
      onSearch={onRefresh}
      active={[kind, library, view !== "all"].filter(Boolean).length}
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
      {kinds.length > 1 && (
        <FilterSelect
          label="Type"
          value={kind}
          options={[
            ["", "All types"],
            ...kinds.map((value) => [value, kindLabels[value]!] as const),
          ]}
          onChange={onKind}
        />
      )}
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
