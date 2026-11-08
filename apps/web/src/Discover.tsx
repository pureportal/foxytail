import { useCallback, useEffect, useMemo, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type {
  BookCategory,
  DiscoverGenre,
  DiscoverItem,
  DiscoverPage,
  Identity,
  MusicList,
} from "@foxytail/contracts";
import { BookDiscover } from "./books/BookDiscover";
import { MusicDiscover } from "./MusicDiscover";
import { DiscoverImageView } from "./DiscoverPoster";
import { DiscoverDetails } from "./DiscoverDetails";
import { DiscoverSpotlight } from "./DiscoverSpotlight";
import { FilterSelect, FilterToggle, TitleFilters } from "./TitleFilters";
import { Icon } from "./Icon";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { searchString } from "./routes";
import "./discover.css";
import { TabIndicator } from "./TabIndicator";

const kinds = [
  ["movie", "Movies"],
  ["series", "Series"],
  ["anime", "Anime"],
  ["books", "Books"],
  ["music", "Music"],
  ["adult", "Adult"],
  ["hentai", "Hentai"],
] as const;
type Kind = (typeof kinds)[number][0];
const restrictedKinds: readonly Kind[] = ["adult", "hentai"];
const bookCategories: readonly BookCategory[] = ["book", "children", "comic", "manga"];
const musicLists: readonly MusicList[] = ["trending", "popular", "new"];

const lists = [
  ["trending", "Trending"],
  ["popular", "Popular"],
  ["new", "New releases"],
  ["upcoming", "Coming soon"],
  ["top_rated", "Top rated"],
] as const;
type List = (typeof lists)[number][0];

const kindLists: Partial<Record<Kind, readonly List[]>> = {
  adult: ["new"],
  hentai: ["popular", "new", "top_rated"],
};

function listsFor(kind: Kind) {
  const allowed = kindLists[kind];
  return allowed ? lists.filter(([list]) => allowed.includes(list)) : lists;
}

const sorts = [
  ["", "Default order"],
  ["popular", "Most popular"],
  ["rating", "Highest rated"],
  ["newest", "Newest"],
] as const;

const languages = [
  ["", "Any language"],
  ["en", "English"],
  ["de", "German"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
] as const;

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
      ([value]) => value === params.get("kind") && (unlocked || !restrictedKinds.includes(value)),
    )?.[0] ?? "movie";
  return {
    kind: kind as Kind,
    list: listsFor(kind).find(([value]) => value === params.get("list"))?.[0] ?? null,
    query: params.get("q") ?? "",
    genre: params.get("genre") ?? "",
    year: params.get("year") ?? "",
    sort: sorts.find(([value]) => value === params.get("sort"))?.[0] ?? "",
    language: params.get("language") ?? "",
    hideOwned: params.get("owned") === "hide",
    category: bookCategories.find((value) => value === params.get("category")) ?? "book",
    musicList: musicLists.find((value) => value === params.get("list")) ?? "trending",
  };
}
type Filters = ReturnType<typeof readFilters>;

function pageUrl(filters: Filters, page: number, list: List | null = filters.list) {
  const values = new URLSearchParams({ kind: filters.kind, page: String(page) });
  if (filters.query.trim()) values.set("query", filters.query.trim());
  else if (list) values.set("list", list);
  for (const name of ["genre", "year", "sort", "language"] as const)
    if (filters[name]) values.set(name, filters[name]);
  return `/api/v1/discover?${values}`;
}

function DiscoverCard({
  api,
  item,
  open,
}: {
  api: Api;
  item: DiscoverItem;
  open: (item: DiscoverItem) => void;
}) {
  const state = item.in_library
    ? "owned"
    : item.request
      ? item.request.status === "needs_attention"
        ? "attention"
        : "requested"
      : null;
  const stateLabel =
    state === "owned"
      ? "In library"
      : state === "attention"
        ? "Needs attention"
        : state && "Requested";
  const label = [
    item.title,
    item.year ?? "TBA",
    item.rating ? `rated ${item.rating.toFixed(1)} of 10` : null,
    stateLabel,
  ]
    .filter(Boolean)
    .join(", ");
  return (
    <li className="discover-card" data-discover-id={`${item.entity}:${item.id}`}>
      <button type="button" aria-label={label} onClick={() => open(item)}>
        <span className="discover-card-art">
          <span className="discover-card-missing" aria-hidden="true">
            <Icon name={item.entity === "movie" ? "movies" : "series"} />
          </span>
          <DiscoverImageView api={api} file={item.poster} size="w342" />
          {state && (
            <span className="discover-card-state" data-state={state}>
              {state === "owned" && <Icon name="check" />}
              {stateLabel}
            </span>
          )}
        </span>
        <span className="discover-card-title" title={item.title}>
          {item.title}
        </span>
        <span className="discover-card-meta">
          {item.year ?? "TBA"}
          {item.rating ? ` · ★ ${item.rating.toFixed(1)}` : null}
        </span>
      </button>
    </li>
  );
}

function DiscoverRow({
  api,
  filters,
  list,
  label,
  run,
  open,
  seeAll,
  version,
  spotlight = false,
}: {
  api: Api;
  filters: Filters;
  list: List;
  label: string;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (item: DiscoverItem) => void;
  seeAll: () => void;
  version: number;
  spotlight?: boolean;
}) {
  const [items, setItems] = useState<DiscoverItem[] | null>(null);
  const url = pageUrl(filters, 1, list);
  useEffect(() => {
    let active = true;
    setItems(null);
    void run(async () => {
      const page = await api.request<DiscoverPage>(url);
      if (active) setItems(page.items);
    });
    return () => {
      active = false;
    };
  }, [api, url, run, version]);
  const visible = items?.filter((item) => !filters.hideOwned || !item.in_library);
  if (visible && !visible.length) return null;
  return (
    <>
      {spotlight && visible && <DiscoverSpotlight api={api} items={visible} open={open} />}
      <section className="discover-row" aria-label={label}>
        <header>
          <h2>{label}</h2>
          <button type="button" className="discover-see-all" onClick={seeAll}>
            See all
          </button>
        </header>
        {visible ? (
          <ul className="discover-strip">
            {visible.map((item) => (
              <DiscoverCard key={item.id} api={api} item={item} open={open} />
            ))}
          </ul>
        ) : (
          <div className="discover-strip-skeleton" aria-hidden="true">
            {Array.from({ length: 8 }, (_, index) => (
              <span key={index} />
            ))}
          </div>
        )}
      </section>
    </>
  );
}

function DiscoverGrid({
  api,
  filters,
  run,
  open,
  version,
}: {
  api: Api;
  filters: Filters;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (item: DiscoverItem) => void;
  version: number;
}) {
  const [pages, setPages] = useState<DiscoverPage[] | null>(null);
  const [loading, setLoading] = useState(false);
  const url = pageUrl(filters, 1);
  useEffect(() => {
    let active = true;
    setPages(null);
    setLoading(true);
    void run(async () => {
      try {
        const page = await api.request<DiscoverPage>(url);
        if (active) setPages([page]);
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, url, run, version]);
  if (!pages) return <MediaGridSkeleton />;
  const seen = new Set<string>();
  const items = pages
    .flatMap((page) => page.items)
    .filter((item) => {
      if (seen.has(item.id) || (filters.hideOwned && item.in_library)) return false;
      seen.add(item.id);
      return true;
    });
  const last = pages[pages.length - 1]!;
  return (
    <>
      {items.length ? (
        <ul className="discover-grid">
          {items.map((item) => (
            <DiscoverCard key={item.id} api={api} item={item} open={open} />
          ))}
        </ul>
      ) : (
        <div className="empty-state">
          <h2>No titles found</h2>
        </div>
      )}
      {last.page < last.total_pages && (
        <button
          type="button"
          className="discover-more"
          disabled={loading}
          onClick={() => {
            setLoading(true);
            void run(async () => {
              try {
                const next = await api.request<DiscoverPage>(pageUrl(filters, last.page + 1));
                setPages((current) => [...(current ?? []), next]);
              } finally {
                setLoading(false);
              }
            });
          }}
        >
          {loading ? "Loading…" : "More titles"}
        </button>
      )}
    </>
  );
}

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
  const [query, setQuery] = useState(filters.query);
  const [genres, setGenres] = useState<DiscoverGenre[]>([]);
  const [selected, setSelected] = useState<DiscoverItem | null>(null);
  const [version, setVersion] = useState(0);
  const update = useCallback(
    (changes: Partial<Filters>, replace = false) => {
      const next = { ...filters, ...changes };
      onRoute(
        {
          detail: null,
          search: searchString({
            kind: next.kind === "movie" ? null : next.kind,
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
    setQuery(filters.query);
  }, [filters.query]);
  useEffect(() => {
    if (query === filters.query) return;
    const timer = setTimeout(() => update({ query }, true), 350);
    return () => clearTimeout(timer);
  }, [query, filters.query, update]);
  const external = filters.kind === "books" || filters.kind === "music";
  useEffect(() => {
    if (external) return;
    let active = true;
    void run(async () => {
      const result = await api.request<DiscoverGenre[]>(
        `/api/v1/discover/genres?kind=${filters.kind}`,
      );
      if (active) setGenres(result);
    });
    return () => {
      active = false;
    };
  }, [api, run, filters.kind, external]);
  const activeFilters = [filters.genre, filters.year, filters.language].filter(Boolean).length;
  const browsing = !filters.list && !filters.query.trim() && !activeFilters && !filters.sort;
  const heading = filters.query.trim()
    ? "Search results"
    : (lists.find(([value]) => value === filters.list)?.[1] ?? (browsing ? null : "Results"));
  const replaceRoute = (values: Record<string, string | null>) =>
    onRoute({ detail: null, search: searchString(values) }, true);
  const kindNavigation = (
    <div className="discover-heading">
      <h1>Discover</h1>
      <nav className="discover-kinds" aria-label="Media type">
        <TabIndicator />
        {kinds
          .filter(([value]) => identity.unlocked || !restrictedKinds.includes(value))
          .map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-current={filters.kind === value ? "page" : undefined}
              onClick={() => update({ kind: value, genre: "" })}
            >
              {label}
            </button>
          ))}
      </nav>
    </div>
  );
  if (filters.kind === "books")
    return (
      <section className="discover-page">
        {kindNavigation}
        <BookDiscover
          api={api}
          identity={identity}
          category={filters.category}
          query={filters.query}
          onChange={(category, query) =>
            replaceRoute({
              kind: "books",
              category: category === "book" ? null : category,
              q: query || null,
            })
          }
          onOpenLibrary={(title) => openLibrary("Books", title)}
          onOpenSettings={() => openSettings("metadata")}
        />
      </section>
    );
  if (filters.kind === "music")
    return (
      <section className="discover-page">
        {kindNavigation}
        <MusicDiscover
          api={api}
          identity={identity}
          list={filters.musicList}
          query={filters.query}
          onChange={(list, query) =>
            replaceRoute({
              kind: "music",
              list: list === "trending" ? null : list,
              q: query || null,
            })
          }
          onOpenLibrary={(title) => openLibrary("Music", title)}
          onOpenSettings={() => openSettings("metadata")}
        />
      </section>
    );
  return (
    <section className="discover-page">
      {kindNavigation}
      <TitleFilters
        label="Discover"
        searchLabel="Search titles"
        placeholder="Search movies and series"
        query={query}
        onQuery={setQuery}
        onSearch={() => update({ query })}
        active={activeFilters}
        sort={{
          value: filters.sort,
          options: Object.fromEntries(sorts),
          onChange: (sort) => update({ sort: sort as Filters["sort"] }),
        }}
        onClear={() => update({ genre: "", year: "", language: "" })}
      >
        <FilterSelect
          label="Genre"
          value={filters.genre}
          options={[
            ["", "Any genre"],
            ...genres.map((genre) => [String(genre.id), genre.name] as const),
          ]}
          onChange={(genre) => update({ genre })}
        />
        <FilterSelect
          label="Year"
          value={filters.year}
          options={years}
          onChange={(year) => update({ year })}
        />
        {filters.kind !== "anime" && filters.kind !== "hentai" && (
          <FilterSelect
            label="Original language"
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
        listsFor(filters.kind).map(([list, label], position) => (
          <DiscoverRow
            key={`${filters.kind}:${list}`}
            api={api}
            filters={filters}
            list={list}
            label={label}
            run={run}
            open={setSelected}
            seeAll={() => update({ list })}
            version={version}
            spotlight={position === 0}
          />
        ))
      ) : (
        <DiscoverGrid api={api} filters={filters} run={run} open={setSelected} version={version} />
      )}
      {selected && (
        <DiscoverDetails
          api={api}
          identity={identity}
          item={selected}
          kind={filters.kind}
          run={run}
          onClose={() => setSelected(null)}
          onRequested={() => setVersion((value) => value + 1)}
          openRequests={openRequests}
          openSettings={openSettings}
        />
      )}
    </section>
  );
}
