import { useState, type ReactNode } from "react";
import { View } from "react-native";
import type { BookSort, WatchStatus } from "@foxytail/contracts";
import {
  bookSortChoices,
  languageName,
  readingStatusLabels,
  type BookFilters,
} from "@foxytail/features";
import { Choice } from "./Choice";
import { Chip, ChipRow } from "./controls";
import { FilterSheet, FiltersButton, MultiFilter, SelectFilter } from "./FilterSheet";
import { Tabs } from "./PageHeading";

type BookFacets = {
  authors: readonly string[];
  genres: readonly string[];
  languages: readonly string[];
};

function selections(
  filters: BookFilters,
): { key: string; label: string; change: Partial<BookFilters> }[] {
  return [
    ...(filters.author ? [{ key: "author", label: filters.author, change: { author: "" } }] : []),
    ...(filters.series ? [{ key: "series", label: filters.series, change: { series: "" } }] : []),
    ...filters.genres.map((genre) => ({
      key: `genre:${genre}`,
      label: genre,
      change: { genres: filters.genres.filter((entry) => entry !== genre) },
    })),
    ...(filters.language
      ? [
          {
            key: "language",
            label: languageName(filters.language) || filters.language,
            change: { language: "" },
          },
        ]
      : []),
    ...(filters.publisher
      ? [{ key: "publisher", label: filters.publisher, change: { publisher: "" } }]
      : []),
    ...(filters.year !== null
      ? [{ key: "year", label: String(filters.year), change: { year: null } }]
      : []),
    ...(filters.status
      ? [
          {
            key: "status",
            label: readingStatusLabels[filters.status],
            change: { status: "" as const },
          },
        ]
      : []),
  ];
}

export function BookBrowsing({
  filters,
  query,
  facets,
  active,
  disabled,
  apply,
  clear,
  search,
}: {
  filters: BookFilters;
  query: string;
  facets: BookFacets;
  active: number;
  disabled: boolean;
  apply: (change: Partial<BookFilters>) => void;
  clear: () => void;
  search: ReactNode;
}) {
  const [sheet, setSheet] = useState(false);
  const showSeries = filters.view === "series" && !filters.series;
  return (
    <View style={{ gap: 4, marginBottom: 8 }}>
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        {search}
        {!showSeries && (
          <Choice
            icon="sort"
            label="Sort"
            options={(Object.entries(bookSortChoices(filters, query)) as [BookSort, string][]).map(
              ([id, label]) => ({ id, label }),
            )}
            value={filters.sort}
            disabled={disabled}
            change={(sort) => apply({ sort })}
          />
        )}
        <Tabs
          options={[
            ["titles", "Titles"],
            ["series", "Series"],
          ]}
          value={showSeries ? "series" : "titles"}
          disabled={disabled}
          change={(view) => apply({ view, series: "" })}
        />
      </View>
      <ChipRow>
        <FiltersButton active={active} disabled={disabled} open={() => setSheet(true)} />
        {selections(filters).map((selection) => (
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
        {active > 0 && <Chip title="Clear all" disabled={disabled} action={clear} />}
      </ChipRow>
      {sheet && (
        <FilterSheet active={active} clear={clear} close={() => setSheet(false)}>
          {facets.authors.length > 0 && (
            <SelectFilter
              label="Author"
              value={filters.author}
              options={[
                ["", "Any author"],
                ...[...new Set([filters.author, ...facets.authors].filter(Boolean))].map(
                  (author) => [author, author] as const,
                ),
              ]}
              change={(author) => apply({ author })}
            />
          )}
          <MultiFilter
            label="Genres"
            values={filters.genres}
            options={facets.genres}
            change={(genres) => apply({ genres })}
          />
          {facets.languages.length > 1 && (
            <SelectFilter
              label="Language"
              value={filters.language}
              options={[
                ["", "Any language"],
                ...facets.languages.map(
                  (language) => [language, languageName(language) || language] as const,
                ),
              ]}
              change={(language) => apply({ language })}
            />
          )}
          <SelectFilter<WatchStatus | "">
            label="Status"
            value={filters.status}
            options={[
              ["", "Any status"],
              ...(Object.entries(readingStatusLabels) as [WatchStatus, string][]),
            ]}
            change={(status) => apply({ status })}
          />
        </FilterSheet>
      )}
    </View>
  );
}
