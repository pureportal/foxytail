import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { Book, BookCategory, BookSeries, Identity } from "@foxytail/contracts";
import {
  Books as Model,
  activeBookFilterCount,
  bookCategoryLabels,
  bookEditions,
  bookSortChoices,
  defaultBookFilters,
  languageName,
  readingPercent,
  readingStatusLabels,
  type BookFilters,
} from "@foxytail/features";
import { ManageLibrariesButton } from "./CategoryTabs";
import { MediaPoster } from "./MediaPoster";
import { bookActions } from "./catalogActions";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { InfiniteScroll } from "./InfiniteScroll";
import { TabIndicator } from "./TabIndicator";
import { FilterSelect, TitleFilters } from "./TitleFilters";
import { MultiValueFilter } from "./MultiValueFilter";
import { PageSpinner, Spinner } from "./Spinner";
import { useCatalogFocus } from "./useCatalogFocus";
import { BookCover } from "./books/BookCover";
import { BookCard } from "./books/BookCard";
import { BookDetail } from "./books/BookDetail";
import { Icon } from "./Icon";
import { LoadFailed } from "./LoadFailed";
import { ReadingShelf } from "./books/ReadingShelf";
import { bookFilters, bookSearch, readerFile, searchQuery, type ReturnTo } from "./routes";
import "./books/books.css";

const Reader = lazy(() => import("./reader/Reader").then(({ Reader }) => ({ default: Reader })));

const bookKinds = ["book", "children", "comic", "manga"] as const;

type BookRoute = { detail: string | null; search: string };

function SeriesCard({
  api,
  series,
  disabled,
  onOpen,
}: {
  api: Api;
  series: BookSeries;
  disabled: boolean;
  onOpen: () => void;
}) {
  return (
    <MediaPoster
      api={api}
      id={series.firstId}
      title={series.name}
      artwork={series.artwork}
      icon="book"
      fallback={<BookCover title={series.name} authors={series.authors} />}
      watched={series.finished === series.volumes}
      progress={series.finished > 0 ? series.finished / series.volumes : undefined}
      disabled={disabled}
      onOpen={onOpen}
    >
      <span>
        {series.volumes === 1 ? "1 volume" : `${series.volumes} volumes`}
        {series.finished > 0 && series.finished < series.volumes
          ? ` · ${series.finished} read`
          : ""}
      </span>
    </MediaPoster>
  );
}

export function Books({
  api,
  identity,
  run,
  route,
  onRoute,
  back,
  manage,
  findBooks,
  readRemotely,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  route: BookRoute;
  onRoute: (route: BookRoute, replace?: boolean) => void;
  back: ReturnTo;
  manage: (page: string) => void;
  findBooks: (category: BookCategory | "") => void;
  readRemotely: ((book: string) => Promise<void>) | null;
}) {
  const admin = identity.admin;
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const focus = useCatalogFocus(state.selected?.book.id);
  const routeQuery = searchQuery(route.search);
  const filters = useMemo(() => bookFilters(route.search), [route.search]);
  const reading = readerFile(route.search);
  const listKey = bookSearch(routeQuery, filters);
  const [query, setQuery] = useState(routeQuery);
  const loaded = useRef<string | null>(null);
  const shelf = useRef<BookCategory | "" | null>(null);
  const [faceted, setFaceted] = useState(false);
  const [shelved, setShelved] = useState(false);
  const disabled = state.loading || state.busy;
  useEffect(() => {
    void run(() => model.loadFacets(filters.category, filters.library)).then(() =>
      setFaceted(true),
    );
  }, [model, run, filters.category, filters.library]);
  useEffect(() => {
    if (route.detail) {
      shelf.current = null;
      return;
    }
    if (shelf.current === filters.category) return;
    shelf.current = filters.category;
    void run(() => model.loadReading(filters.category)).then(() => setShelved(true));
  }, [model, run, filters.category, route.detail]);
  useEffect(() => {
    let disposed = false;
    const detail = route.detail;
    const reload = loaded.current !== listKey;
    if (!detail) {
      if (model.getSnapshot().selected) model.close();
      if (!reload) return;
    } else if (model.getSnapshot().selected?.book.id === detail) return;
    void run(async () => {
      if (!detail) {
        await model.refresh(routeQuery, filters);
        if (!disposed) loaded.current = listKey;
        return;
      }
      try {
        await model.select(detail);
      } catch (error) {
        await Promise.allSettled([
          reload ? model.refresh(routeQuery, filters) : null,
          model.loadReading(filters.category),
        ]);
        if (!disposed) {
          loaded.current = listKey;
          shelf.current = filters.category;
          setShelved(true);
          onRoute({ detail: null, search: route.search }, true);
        }
        throw error;
      }
    });
    return () => {
      disposed = true;
    };
  }, [model, run, listKey, route.detail]);
  useEffect(() => {
    setQuery((current) => (current.trim() === routeQuery ? current : routeQuery));
  }, [routeQuery]);
  useEffect(() => {
    if (query.trim() === routeQuery) return;
    const timer = setTimeout(
      () => onRoute({ detail: null, search: bookSearch(query, filters) }, true),
      300,
    );
    return () => clearTimeout(timer);
  }, [query, listKey]);
  const selectedTitle = state.selected?.book.title;
  useEffect(() => {
    if (!selectedTitle) return;
    document.title = `${selectedTitle} · Foxytail`;
    return () => {
      document.title = "Books · Foxytail";
    };
  }, [selectedTitle]);
  const applyFilters = (change: Partial<BookFilters>) =>
    onRoute({ detail: null, search: bookSearch(query, { ...filters, ...change }) }, true);
  const browse = (change: Partial<BookFilters>) => {
    setQuery("");
    onRoute({
      detail: null,
      search: bookSearch("", { ...defaultBookFilters, category: filters.category, ...change }),
    });
    window.scrollTo({ top: 0 });
  };
  const open = (book: string) => onRoute({ detail: book, search: listKey });
  const actions = (book: Book) =>
    bookActions({
      admin,
      run,
      open: () => open(book.id),
      state: {
        favorite: book.favorite,
        watched: readingPercent(book.progress) === 100,
        started: (readingPercent(book.progress) ?? 0) > 0,
        setFavorite: (favorite) => model.setFavorite(book, favorite),
        setWatched: (finished) => model.markFinished(book, finished),
      },
    });
  const openReader = (file: string) =>
    onRoute({
      detail: route.detail,
      search: `${route.search ? `${route.search}&` : "?"}read=${encodeURIComponent(file)}`,
    });
  const switchReader = (file: string) => {
    const params = new URLSearchParams(route.search);
    params.set("read", file);
    onRoute({ detail: route.detail, search: `?${params}` }, true);
  };
  const closeReader = () => {
    const params = new URLSearchParams(route.search);
    params.delete("read");
    const search = params.toString();
    onRoute({ detail: route.detail, search: search ? `?${search}` : "" }, true);
  };
  const categories = state.facets.categories;
  const filtered = Boolean(routeQuery) || activeBookFilterCount(filters) > 0;
  const showSeries = filters.view === "series" && !filters.series;
  const empty = showSeries ? state.series.length === 0 : state.books.length === 0;
  const file = reading && state.selected?.files.find((entry) => entry.id === reading);
  return (
    <section className="media-catalog books" aria-label="Books" aria-busy={state.loading}>
      {!state.selected && route.detail ? (
        <PageSpinner label="Loading book" />
      ) : state.selected ? (
        <>
          <BookDetail
            api={api}
            detail={state.selected}
            related={state.related}
            busy={disabled}
            heading={focus.heading}
            back={back}
            onRead={
              readRemotely
                ? () => void run(() => readRemotely(state.selected!.book.id))
                : openReader
            }
            onOpen={open}
            actions={actions}
            onBrowse={browse}
            onFinished={(finished) =>
              void run(() => model.markFinished(state.selected!.book, finished))
            }
            onFavorite={(favorite) =>
              void run(() => model.setFavorite(state.selected!.book, favorite))
            }
          />
          {file && (
            <Suspense
              fallback={
                <div className="reader reader-loading">
                  <Spinner label="Opening book" large />
                </div>
              }
            >
              <Reader
                key={file.id}
                api={api}
                book={state.selected.book}
                file={file}
                editions={bookEditions(state.selected)}
                rightToLeft={state.selected.rightToLeft}
                onProgress={(progress) => model.updateProgress(state.selected!.book.id, progress)}
                onProgressError={(error) => void run(() => Promise.reject(error))}
                onEdition={switchReader}
                onClose={closeReader}
              />
            </Suspense>
          )}
        </>
      ) : !faceted || !shelved ? (
        <PageSpinner label="Loading books" />
      ) : (
        <>
          <div className="page-heading">
            <h1>Books</h1>
            {categories.length > 1 && (
              <nav className="view-tabs category-tabs" aria-label="Book categories">
                <TabIndicator />
                <button
                  aria-current={filters.category ? undefined : "page"}
                  onClick={() => applyFilters({ category: "", author: "", series: "", genres: [] })}
                >
                  All
                </button>
                {categories.map(({ category }) => (
                  <button
                    key={category}
                    aria-current={filters.category === category ? "page" : undefined}
                    onClick={() =>
                      applyFilters({
                        category: category as BookCategory,
                        author: "",
                        series: "",
                        genres: [],
                      })
                    }
                  >
                    {bookCategoryLabels[category]}
                  </button>
                ))}
              </nav>
            )}
            {!identity.child && (
              <div className="actions">
                <button className="button-with-icon" onClick={() => findBooks(filters.category)}>
                  <Icon name="discover" />
                  Find books
                </button>
                {admin && (
                  <ManageLibrariesButton
                    api={api}
                    kinds={bookKinds}
                    library={filters.library}
                    management={{ admin, run, manage }}
                  />
                )}
              </div>
            )}
          </div>
          <TitleFilters
            label="Books"
            searchLabel="Search books"
            placeholder="Titles, authors or series"
            query={query}
            onQuery={setQuery}
            onSearch={() => onRoute({ detail: null, search: bookSearch(query, filters) }, true)}
            sort={
              showSeries
                ? undefined
                : {
                    value: filters.sort,
                    options: bookSortChoices(filters, routeQuery),
                    onChange: (sort) => applyFilters({ sort: sort as BookFilters["sort"] }),
                  }
            }
            active={activeBookFilterCount(filters)}
            actions={
              <div className="segmented" role="group" aria-label="Group by">
                <button
                  type="button"
                  aria-pressed={!showSeries}
                  onClick={() => applyFilters({ view: "titles", series: "" })}
                >
                  Titles
                </button>
                <button
                  type="button"
                  aria-pressed={showSeries}
                  onClick={() => applyFilters({ view: "series", series: "" })}
                >
                  Series
                </button>
              </div>
            }
            selections={[
              ...(filters.series
                ? [
                    {
                      kind: "series",
                      value: filters.series,
                      icon: "book" as const,
                      onRemove: () => applyFilters({ series: "" }),
                    },
                  ]
                : []),
              ...(filters.publisher
                ? [
                    {
                      kind: "publisher",
                      value: filters.publisher,
                      icon: "library" as const,
                      onRemove: () => applyFilters({ publisher: "" }),
                    },
                  ]
                : []),
              ...(filters.year !== null
                ? [
                    {
                      kind: "year",
                      value: String(filters.year),
                      icon: "calendar" as const,
                      onRemove: () => applyFilters({ year: null }),
                    },
                  ]
                : []),
            ]}
            onClear={() =>
              applyFilters({
                ...defaultBookFilters,
                category: filters.category,
                library: filters.library,
                sort: filters.sort,
                view: filters.view,
              })
            }
          >
            {state.facets.authors.length > 0 && (
              <FilterSelect
                label="Author"
                value={filters.author}
                options={[
                  ["", "Any author"],
                  ...[
                    ...new Set(
                      [filters.author, ...state.facets.authors].filter((author) => author !== ""),
                    ),
                  ].map((author) => [author, author] as const),
                ]}
                onChange={(author) => applyFilters({ author })}
              />
            )}
            {state.facets.genres.length > 0 && (
              <MultiValueFilter
                label="Genres"
                values={filters.genres}
                options={state.facets.genres}
                onChange={(genres) => applyFilters({ genres })}
                noun="genre"
                icon="tag"
              />
            )}
            {state.facets.languages.length > 1 && (
              <FilterSelect
                label="Language"
                value={filters.language}
                options={[
                  ["", "Any language"],
                  ...state.facets.languages.map(
                    (language) => [language, languageName(language) || language] as const,
                  ),
                ]}
                onChange={(language) => applyFilters({ language })}
              />
            )}
            <FilterSelect
              label="Status"
              value={filters.status}
              options={[["", "Any status"], ...Object.entries(readingStatusLabels)]}
              onChange={(status) => applyFilters({ status: status as BookFilters["status"] })}
            />
          </TitleFilters>
          {!filtered && state.reading.length > 0 && (
            <ReadingShelf api={api} books={state.reading} onOpen={open} actions={actions} />
          )}
          {state.loading && (
            <p role="status" className="sr-only">
              Loading books
            </p>
          )}
          {state.loading && empty ? (
            <MediaGridSkeleton />
          ) : showSeries ? (
            <ul ref={focus.list} className="media-grid" aria-label="Series">
              {state.series.map((series) => (
                <SeriesCard
                  key={series.name}
                  api={api}
                  series={series}
                  disabled={state.busy}
                  onOpen={() => applyFilters({ view: "titles", series: series.name })}
                />
              ))}
            </ul>
          ) : (
            <ul ref={focus.list} className="media-grid" aria-label="Books">
              {state.books.map((book) => (
                <BookCard
                  key={book.id}
                  api={api}
                  book={book}
                  disabled={state.busy}
                  onOpen={() => open(book.id)}
                  actions={() => actions(book)}
                />
              ))}
            </ul>
          )}
          {!state.loading && empty && state.failed && (
            <LoadFailed
              retry={() =>
                void run(async () => {
                  await Promise.all([
                    model.refresh(),
                    model.loadFacets(filters.category, filters.library),
                    model.loadReading(filters.category),
                  ]);
                })
              }
            />
          )}
          {!state.loading && empty && !state.failed && (
            <div className="empty-state">
              <h2>
                {filtered ? "No matching books" : showSeries ? "No series yet" : "No books yet"}
              </h2>
              {filtered ? (
                <button
                  onClick={() => {
                    setQuery("");
                    onRoute(
                      {
                        detail: null,
                        search: bookSearch("", {
                          ...defaultBookFilters,
                          category: filters.category,
                          view: filters.view,
                        }),
                      },
                      true,
                    );
                  }}
                >
                  Clear filters
                </button>
              ) : (
                !showSeries && (
                  <p>
                    {admin
                      ? "Add a folder of type Books, Comics or Manga to a library in Settings."
                      : "Ask an administrator for library access."}
                  </p>
                )
              )}
            </div>
          )}
          {(state.cursor || state.seriesCursor) && (
            <InfiniteScroll
              cursor={state.cursor ?? state.seriesCursor!}
              loading={disabled}
              label="Loading more books"
              onMore={() => void run(() => model.more())}
            />
          )}
        </>
      )}
    </section>
  );
}
