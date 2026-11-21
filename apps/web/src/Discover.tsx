import { useCallback, useEffect, useMemo, useState } from "react";
import type { Api } from "@foxytail/sdk";
import {
  bookCategoryLabels,
  discoverBookCategories as bookCategories,
  discoverFiltersFor as filtersFor,
  discoverGenresPath,
  discoverKinds as kinds,
  discoverLanguages as languages,
  discoverListsFor as listsFor,
  discoverProviderSetup,
  discoverSearchCopy,
  discoverSorts as sorts,
  discoverTab,
  discoverTabs,
  discoverVariants,
  restrictedDiscoverKinds as restrictedKinds,
  autoRequestTarget,
  findAutoRequest,
  loadAutoRequests,
  type AutoRequestRule,
  type DiscoverList as List,
  type DiscoverSearch,
} from "@foxytail/features";
import type { DiscoverGenre, DiscoverItem, Identity } from "@foxytail/contracts";
import { AutoRequestButton } from "./AutoRequestButton";
import { DiscoverDetails } from "./DiscoverDetails";
import { DiscoverGrid, DiscoverRow } from "./DiscoverBrowse";
import { FilterSelect, FilterToggle, TitleFilters } from "./TitleFilters";
import { Icon } from "./Icon";
import { searchString } from "./routes";
import { TabIndicator } from "./TabIndicator";
import "./discover.css";

const thisYear = new Date().getFullYear();
const years = [
  ["", "Any year"] as const,
  ...Array.from({ length: 40 }, (_, index) => {
    const year = String(thisYear + 1 - index);
    return [year, year] as const;
  }),
];

type DiscoverRoute = { detail: string | null; search: string };

function readFilters(search: string, unlocked: boolean) {
  const params = new URLSearchParams(search);
  const kind =
    kinds.find(
      (value) => value === params.get("kind") && (unlocked || !restrictedKinds.includes(value)),
    ) ?? "movie";
  const category = bookCategories.find((value) => value === params.get("category")) ?? "book";
  const supported = filtersFor(kind, category);
  return {
    kind,
    category,
    list: listsFor(kind, category).find(([value]) => value === params.get("list"))?.[0] ?? null,
    query: params.get("q")?.trim() ?? "",
    genre: supported.genre ? (params.get("genre") ?? "") : "",
    year: supported.year ? (params.get("year") ?? "") : "",
    sort: supported.sort ? (sorts.find(([value]) => value === params.get("sort"))?.[0] ?? "") : "",
    language: supported.language ? (params.get("language") ?? "") : "",
    hideOwned: params.get("owned") === "hide",
  };
}
type Filters = ReturnType<typeof readFilters>;

export function Discover({
  api,
  identity,
  run,
  route,
  onRoute,
  openRequests,
  openSettings,
  openLibrary,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  route: DiscoverRoute;
  onRoute: (route: DiscoverRoute, replace?: boolean) => void;
  openRequests: () => void;
  openSettings: (page?: string) => void;
  openLibrary: (screen: "Books" | "Music", query: string) => void;
}) {
  const filters = useMemo(
    () => readFilters(route.search, identity.unlocked),
    [route.search, identity.unlocked],
  );
  const supported = filtersFor(filters.kind, filters.category);
  const lists = listsFor(filters.kind, filters.category);
  const [query, setQuery] = useState(filters.query);
  const [genres, setGenres] = useState<DiscoverGenre[]>([]);
  const [selected, setSelected] = useState<{ item: DiscoverItem; integration: string } | null>(
    null,
  );
  const [setup, setSetup] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [autoRequests, setAutoRequests] = useState<AutoRequestRule[] | null>(null);
  useEffect(() => {
    if (!identity.admin) return;
    let active = true;
    void run(async () => {
      const rules = await loadAutoRequests(api);
      if (active) setAutoRequests(rules);
    });
    return () => {
      active = false;
    };
  }, [api, run, identity.admin]);
  const autoRequestAction = (list: string, label: string) => {
    const target = autoRequestTarget(filters.kind, list);
    if (!target || !autoRequests) return undefined;
    return (
      <AutoRequestButton
        key={`${target.kind}:${target.list}`}
        api={api}
        target={target}
        label={label}
        rule={findAutoRequest(autoRequests, target)}
        run={run}
        onSaved={setAutoRequests}
      />
    );
  };
  const update = useCallback(
    (changes: Partial<Filters>, replace = false) => {
      const next = { ...filters, ...changes };
      onRoute(
        {
          detail: null,
          search: searchString({
            kind: next.kind === "movie" ? null : next.kind,
            category: next.kind === "books" && next.category !== "book" ? next.category : null,
            list: next.list,
            q: next.query.trim() || null,
            genre: next.genre || null,
            year: next.year || null,
            sort: next.sort || null,
            language: next.language || null,
            owned: next.hideOwned ? "hide" : null,
          }),
        },
        replace,
      );
    },
    [filters, onRoute],
  );
  useEffect(() => {
    setQuery((current) => (current.trim() === filters.query ? current : filters.query));
  }, [filters.query]);
  useEffect(() => {
    if (query.trim() === filters.query) return;
    const timer = setTimeout(() => update({ query }, true), 350);
    return () => clearTimeout(timer);
  }, [query, filters.query, update]);
  useEffect(() => {
    setSetup(null);
    setGenres([]);
    if (!supported.genre) return;
    let active = true;
    void run(async () => {
      const result = await api.request<DiscoverGenre[]>(
        discoverGenresPath(filters.kind, filters.category),
      );
      if (active) setGenres(result);
    });
    return () => {
      active = false;
    };
  }, [api, run, filters.kind, filters.category, supported.genre]);
  const search: DiscoverSearch = { ...filters, locales: navigator.languages };
  const activeFilters = [filters.genre, filters.year, filters.language].filter(Boolean).length;
  const browsing = !filters.list && !filters.query && !activeFilters && !filters.sort;
  const heading = filters.query
    ? "Search results"
    : (lists.find(([value]) => value === filters.list)?.[1] ?? (browsing ? null : "Results"));
  const provider = discoverProviderSetup(setup, filters.category);
  const searchCopy = discoverSearchCopy(filters.kind, filters.category);
  const variants = discoverVariants(filters.kind);
  return (
    <section className="discover-page" data-kind={filters.kind}>
      <div className="discover-heading">
        <h1>Discover</h1>
        <nav className="discover-kinds" aria-label="Media type">
          <TabIndicator />
          {discoverTabs
            .filter(([value]) => identity.unlocked || !restrictedKinds.includes(value))
            .map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-current={discoverTab(filters.kind) === value ? "page" : undefined}
                onClick={() => update({ kind: value, genre: "" })}
              >
                {label}
              </button>
            ))}
        </nav>
      </div>
      {variants.length > 0 && (
        <nav className="view-tabs category-tabs discover-categories" aria-label="Category">
          <TabIndicator />
          {variants.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-current={value === filters.kind ? "page" : undefined}
              onClick={() => update({ kind: value, genre: "" })}
            >
              {label}
            </button>
          ))}
        </nav>
      )}
      {filters.kind === "books" && (
        <nav className="view-tabs category-tabs discover-categories" aria-label="Book types">
          <TabIndicator />
          {bookCategories.map((category) => (
            <button
              key={category}
              type="button"
              aria-current={category === filters.category ? "page" : undefined}
              onClick={() => update({ category, genre: "" })}
            >
              {bookCategoryLabels[category]}
            </button>
          ))}
        </nav>
      )}
      <TitleFilters
        label="Discover"
        searchLabel={searchCopy.label}
        placeholder={searchCopy.placeholder}
        query={query}
        onQuery={setQuery}
        onSearch={() => update({ query })}
        active={activeFilters}
        sort={
          supported.sort
            ? {
                value: filters.sort,
                options: Object.fromEntries(sorts),
                onChange: (sort) => update({ sort: sort as Filters["sort"] }),
              }
            : undefined
        }
        onClear={() => update({ genre: "", year: "", language: "" })}
      >
        {supported.genre && (
          <FilterSelect
            label="Genre"
            value={filters.genre}
            options={[["", "Any genre"], ...genres.map((genre) => [genre.id, genre.name] as const)]}
            onChange={(genre) => update({ genre })}
          />
        )}
        {supported.year && (
          <FilterSelect
            label="Year"
            value={filters.year}
            options={years}
            onChange={(year) => update({ year })}
          />
        )}
        {supported.language && (
          <FilterSelect
            label={filters.kind === "books" ? "Language" : "Original language"}
            value={filters.language}
            options={languages}
            onChange={(language) => update({ language })}
          />
        )}
        <FilterToggle
          label="Hide owned"
          pressed={filters.hideOwned}
          onChange={(hideOwned) => update({ hideOwned })}
        />
      </TitleFilters>
      {provider ? (
        <div className="empty-state">
          <h2>{provider} isn't set up</h2>
          {identity.admin ? (
            <button className="primary" onClick={() => openSettings("metadata")}>
              Add {provider}
            </button>
          ) : (
            <p>Ask an administrator to add {provider} in Settings.</p>
          )}
        </div>
      ) : (
        <>
          {!browsing && (
            <div className="discover-grid-heading">
              <button
                type="button"
                className="discover-back"
                onClick={() =>
                  update({ list: null, query: "", genre: "", year: "", sort: "", language: "" })
                }
              >
                <Icon name="back" />
                Discover
              </button>
              {heading && <h2>{heading}</h2>}
            </div>
          )}
          {browsing ? (
            lists.map(([list, label], position) => (
              <DiscoverRow
                key={`${filters.kind}:${filters.category}:${list}`}
                api={api}
                search={search}
                list={list}
                label={label}
                hideOwned={filters.hideOwned}
                run={run}
                open={(item, integration) => setSelected({ item, integration })}
                seeAll={() => update({ list: list as List })}
                onSetup={setSetup}
                version={version}
                spotlight={position === 0}
                action={autoRequestAction(list, label)}
              />
            ))
          ) : (
            <DiscoverGrid
              api={api}
              search={search}
              list={filters.list}
              hideOwned={filters.hideOwned}
              run={run}
              open={(item, integration) => setSelected({ item, integration })}
              onSetup={setSetup}
              version={version}
            />
          )}
        </>
      )}
      {selected && (
        <DiscoverDetails
          api={api}
          identity={identity}
          item={selected.item}
          integration={selected.integration}
          kind={filters.kind}
          run={run}
          onClose={() => setSelected(null)}
          onRequested={() => setVersion((value) => value + 1)}
          openRequests={openRequests}
          openSettings={openSettings}
          openLibrary={
            filters.kind === "books" || filters.kind === "music"
              ? () => openLibrary(filters.kind === "books" ? "Books" : "Music", selected.item.title)
              : undefined
          }
        />
      )}
    </section>
  );
}
