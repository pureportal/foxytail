import type { DiscoverGenre } from "@foxytail/contracts";
import { discoverLanguages, type DiscoverKind, type DiscoverSearch } from "@foxytail/features";
import { Chip, ChipRow } from "./controls";
import { FilterSheet, FiltersButton, SelectFilter, ToggleFilter } from "./FilterSheet";

type Chosen = Pick<DiscoverSearch, "genre" | "year" | "language">;

type FilterProps = {
  kind: DiscoverKind;
  supported: { genre: boolean; year: boolean; language: boolean };
  genres: DiscoverGenre[];
  chosen: Chosen;
  change: (changes: Partial<Chosen>) => void;
  hideOwned: boolean;
  changeHideOwned: (hideOwned: boolean) => void;
};

const cleared: Chosen = { genre: "", year: "", language: "" };
const thisYear = new Date().getFullYear();
const years: (readonly [string, string])[] = [
  ["", "Any year"],
  ...Array.from({ length: 40 }, (_, index) => {
    const year = String(thisYear + 1 - index);
    return [year, year] as const;
  }),
];

function genreOptions(genres: DiscoverGenre[]): (readonly [string, string])[] {
  return [["", "Any genre"], ...genres.map((genre) => [genre.id, genre.name] as const)];
}

function languageLabel(kind: DiscoverKind) {
  return kind === "books" ? "Language" : "Original language";
}

function selections({ kind, supported, genres, chosen }: FilterProps) {
  const genre = genreOptions(genres).find(([id]) => id === chosen.genre)?.[1] ?? chosen.genre;
  const language = discoverLanguages.find(([id]) => id === chosen.language)?.[1] ?? chosen.language;
  return [
    supported.genre && chosen.genre
      ? { key: "genre", label: `Genre: ${genre}`, clear: { genre: "" } }
      : null,
    supported.year && chosen.year
      ? { key: "year", label: `Year: ${chosen.year}`, clear: { year: "" } }
      : null,
    supported.language && chosen.language
      ? { key: "language", label: `${languageLabel(kind)}: ${language}`, clear: { language: "" } }
      : null,
  ].filter((selection) => selection !== null);
}

export function DiscoverFilters({ open, ...filters }: FilterProps & { open: () => void }) {
  const chosen = selections(filters);
  return (
    <ChipRow>
      <FiltersButton active={chosen.length} open={open} />
      {chosen.map((selection) => (
        <Chip
          key={selection.key}
          icon="close"
          selected
          title={selection.label}
          label={`Remove ${selection.label}`}
          action={() => filters.change(selection.clear)}
        />
      ))}
      {filters.hideOwned && (
        <Chip
          icon="close"
          selected
          title="Hide owned"
          label="Remove Hide owned"
          action={() => filters.changeHideOwned(false)}
        />
      )}
      {chosen.length > 0 && <Chip title="Clear all" action={() => filters.change(cleared)} />}
    </ChipRow>
  );
}

export function DiscoverFilterSheet({ close, ...filters }: FilterProps & { close: () => void }) {
  const { kind, supported, genres, chosen, change, hideOwned, changeHideOwned } = filters;
  return (
    <FilterSheet active={selections(filters).length} clear={() => change(cleared)} close={close}>
      {supported.genre && (
        <SelectFilter
          label="Genre"
          value={chosen.genre}
          options={genreOptions(genres)}
          change={(genre) => change({ genre })}
        />
      )}
      {supported.year && (
        <SelectFilter
          label="Year"
          value={chosen.year}
          options={years}
          change={(year) => change({ year })}
        />
      )}
      {supported.language && (
        <SelectFilter
          label={languageLabel(kind)}
          value={chosen.language}
          options={discoverLanguages}
          change={(language) => change({ language })}
        />
      )}
      <ToggleFilter label="Hide owned" value={hideOwned} change={changeHideOwned} />
    </FilterSheet>
  );
}
