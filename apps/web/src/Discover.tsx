import {
  Activity,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type { Api } from "@foxytail/sdk";
import {
  bookCategoryLabels,
  discoverBookCategories as bookCategories,
  discoverFiltersFor as filtersFor,
  discoverGenres,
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
  type DiscoverSearch,
  type DiscoverTarget,
} from "@foxytail/features";
import type { DiscoverGenre, Identity } from "@foxytail/contracts";
import { AutoRequestButton } from "./AutoRequestButton";
import { DiscoverGrid, DiscoverRows } from "./DiscoverBrowse";
import { DiscoverTitlePage } from "./discover/DiscoverTitlePage";
import { rememberDiscoverTarget } from "./discover/discoverMemory";
import {
  useDiscoverActions,
  useRequestedTitles,
  type DiscoverNavigation,
} from "./discover/useDiscoverActions";
import { FilterSelect, FilterToggle, TitleFilters } from "./TitleFilters";
import { Icon } from "./Icon";
import { returnToParentRoute, searchString } from "./routes";
import { TabIndicator } from "./TabIndicator";
import { useDetailScroll } from "./useDetailScroll";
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
    keyword: params.get("tag")?.trim() ?? "",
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
  openTitle,
  playTitle,
  openPerson,
  openRequests,
  openSettings,
  openLibrary,
}: Omit<DiscoverNavigation, "openDiscovered"> & {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  route: DiscoverRoute;
  onRoute: (route: DiscoverRoute, replace?: boolean) => void;
  openPerson: (name: string) => void;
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
  const [genres, setGenres] = useState<DiscoverGenre[] | null>(null);
  const [setup, setSetup] = useState<string | null>(null);
  const version = useRequestedTitles().size;
  const [browsed, setBrowsed] = useState(!route.detail);
  const overview = useRef<HTMLElement>(null);
  const opened = useRef<string | null>(null);
  const keepScroll = useDetailScroll(route.detail);
  const openDiscovered = useCallback(
    (target: DiscoverTarget) => {
      rememberDiscoverTarget(target);
      keepScroll();
      onRoute({ detail: target.item.id, search: route.search });
    },
    [keepScroll, onRoute, route.search],
  );
  const { browsing: actions, follow } = useDiscoverActions({
    api,
    identity,
    run,
    openDiscovered,
    openTitle,
    playTitle,
    openRequests,
  });
  useLayoutEffect(() => {
    if (route.detail) {
      opened.current = route.detail;
      return;
    }
    setBrowsed(true);
    if (opened.current)
      overview.current
        ?.querySelector<HTMLElement>(
          `[data-discover-id$=":${CSS.escape(opened.current)}"] > button`,
        )
        ?.focus({ preventScroll: true });
    opened.current = null;
  }, [route.detail]);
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
    if (!target || !identity.admin) return undefined;
    return (
      <AutoRequestButton
        key={`${target.kind}:${target.list}`}
        api={api}
        target={target}
        label={label}
        rule={autoRequests && findAutoRequest(autoRequests, target)}
        loading={!autoRequests}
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
            tag: next.keyword || null,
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
    setGenres(null);
    if (!supported.genre) return;
    let active = true;
    void run(async () => {
      try {
        const result = await discoverGenres(api, filters.kind, filters.category);
        if (active) setGenres(result);
      } finally {
        if (active) setGenres((current) => current ?? []);
      }
    });
    return () => {
      active = false;
    };
  }, [api, run, filters.kind, filters.category, supported.genre]);
  const search: DiscoverSearch = { ...filters, locales: navigator.languages };
  const activeFilters = [filters.genre, filters.year, filters.language, filters.keyword].filter(
    Boolean,
  ).length;
  const browsing = !filters.list && !filters.query && !activeFilters && !filters.sort;
  const heading = filters.query
    ? "Search results"
    : filters.keyword ||
      (lists.find(([value]) => value === filters.list)?.[1] ?? (browsing ? null : "Results"));
  const provider = discoverProviderSetup(setup, filters.category);
  const searchCopy = discoverSearchCopy(filters.kind, filters.category);
  const variants = discoverVariants(filters.kind);
  const page = route.detail && (
    <DiscoverTitlePage
      key={`${filters.kind}:${route.detail}`}
      api={api}
      identity={identity}
      kind={filters.kind}
      id={route.detail}
      category={filters.category}
      run={run}
      back={{
        label: "Back",
        action: () =>
          returnToParentRoute() || onRoute({ detail: null, search: route.search }, true),
      }}
      browsing={actions}
      follow={follow}
      onTag={(keyword) =>
        update({
          keyword,
          query: "",
          genre: "",
          year: "",
          sort: "",
          language: "",
          list: null,
        })
      }
      openPerson={openPerson}
      openTitle={openTitle}
      openRequests={openRequests}
      openSettings={openSettings}
      openShelf={(item) => openLibrary(filters.kind === "books" ? "Books" : "Music", item.title)}
    />
  );
  if (!browsed) return page;
  return (
    <>
      {page}
      <Activity mode={route.detail ? "hidden" : "visible"}>
        <section ref={overview} className="discover-page" data-kind={filters.kind}>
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
            onClear={() => update({ genre: "", year: "", language: "", keyword: "" })}
          >
            {supported.genre && (
              <FilterSelect
                label="Genre"
                value={filters.genre}
                loading={genres === null}
                options={[
                  ["", "Any genre"],
                  ...(genres ?? []).map((genre) => [genre.id, genre.name] as const),
                ]}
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
                      update({
                        list: null,
                        query: "",
                        genre: "",
                        year: "",
                        sort: "",
                        language: "",
                        keyword: "",
                      })
                    }
                  >
                    <Icon name="back" />
                    Discover
                  </button>
                  {heading && <h2>{heading}</h2>}
                </div>
              )}
              {browsing ? (
                <DiscoverRows
                  key={`${filters.kind}:${filters.category}`}
                  api={api}
                  search={search}
                  lists={lists}
                  hideOwned={filters.hideOwned}
                  run={run}
                  browsing={actions}
                  seeAll={(list) => update({ list })}
                  onSetup={setSetup}
                  version={version}
                  action={autoRequestAction}
                />
              ) : (
                <DiscoverGrid
                  api={api}
                  search={search}
                  list={filters.list}
                  hideOwned={filters.hideOwned}
                  run={run}
                  browsing={actions}
                  onSetup={setSetup}
                  version={version}
                />
              )}
            </>
          )}
        </section>
      </Activity>
    </>
  );
}
