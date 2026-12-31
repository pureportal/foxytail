import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from "react";
import { FlatList, Platform, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Book, BookCategory, BookSeries } from "@foxytail/contracts";
import {
  activeBookFilterCount,
  Books as Model,
  bookByline,
  bookCategoryLabels,
  bookEditions,
  bookFormatLabel,
  bookSortLabels,
  defaultBookFilters,
  languageName,
  languageTag,
  plainOverview,
  preferredFile,
  preferredLanguage,
  readableFiles,
  readingPercent,
  volumeLabel,
  type BookFilters,
} from "@foxytail/features";
import { Text } from "./ThemedText";
import {
  pageScroll,
  Button,
  Chip,
  ChipRow,
  SearchField,
  useStyles,
  LoadFailed,
  Loading,
} from "./controls";
import { ManageLibraries } from "./ManageLibraries";
import { BookBrowsing } from "./BookBrowsing";
import { EmptyCatalog } from "./EmptyCatalog";
import { PageHeading, Tabs } from "./PageHeading";
import { MediaHero, MediaPoster, usePosterColumns, usePosterWidth } from "./MediaPoster";
import { useTheme } from "./ThemeProvider";
import { BookReader, androidReadable } from "./books/BookReader";
import { TitleStateButtons } from "./TitleStateButtons";
import { bookActions } from "./catalogActions";
import { useBack, type ReturnTo } from "./useBack";
import type { BrowsingMemory } from "./browsingMemory";
import { KeptScreen } from "./KeptScreen";
import { useLibraries } from "./useLibraries";
import { useListMemory } from "./useListMemory";
import { useEndlessList } from "./useEndlessList";
import { usePullToRefresh } from "./usePullToRefresh";
import { gridWindow } from "./gridWindow";

const deviceLanguages = [languageTag(Intl.DateTimeFormat().resolvedOptions().locale)];

type Row = { type: "book"; book: Book } | { type: "series"; series: BookSeries };

function seriesMeta(series: BookSeries) {
  const volumes = series.volumes === 1 ? "1 volume" : `${series.volumes} volumes`;
  return series.finished > 0 && series.finished < series.volumes
    ? `${volumes} · ${series.finished} read`
    : volumes;
}

function meta(book: Book) {
  const percent = readingPercent(book.progress);
  return [
    bookByline(book) || bookCategoryLabels[book.category],
    percent !== null && percent > 0 ? (percent === 100 ? "Finished" : `${percent}% read`) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

function BookShelf({
  books,
  render,
}: {
  books: readonly Book[];
  render: (book: Book) => ReactElement;
}) {
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      horizontal
      style={{ marginBottom: 16 }}
      data={books}
      keyExtractor={(book) => book.id}
      showsHorizontalScrollIndicator={false}
      initialNumToRender={8}
      maxToRenderPerBatch={6}
      windowSize={5}
      renderItem={({ item }) => render(item)}
    />
  );
}

const bookKinds = ["book", "children", "comic", "manga"] as const;

export function Books({
  api,
  run,
  initialBook,
  openReader = false,
  readRemotely,
  returnTo,
  browsingMemory,
  admin,
  findBooks,
  manageLibraries,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  initialBook?: string | null;
  openReader?: boolean;
  readRemotely: ((book: string) => Promise<void>) | null;
  returnTo?: ReturnTo;
  browsingMemory: BrowsingMemory;
  admin: boolean;
  findBooks: (() => void) | null;
  manageLibraries: () => void;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const columns = usePosterColumns();
  const memory = useListMemory<Row>("books");
  const shelfWidth = usePosterWidth();
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const actions = (book: Book) =>
    bookActions({
      run,
      open: () => void run(() => model.select(book.id)),
      state: {
        favorite: book.favorite,
        watched: readingPercent(book.progress) === 100,
        started: (readingPercent(book.progress) ?? 0) > 0,
        setFavorite: (favorite) => model.setFavorite(book, favorite),
        setWatched: (finished) => model.markFinished(book, finished),
      },
    });
  const [category, setCategory] = useState<BookCategory | "">("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  const [chosenLanguage, setChosenLanguage] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState<Partial<BookFilters>>({});
  const [restored, setRestored] = useState(false);
  const [listing, setListing] = useState(0);
  const [shelved, setShelved] = useState<BookCategory | "" | null>(null);
  const libraries = useLibraries(api, bookKinds);
  const disabled = state.loading || state.busy;
  const browse = (change: Partial<BookFilters>) => {
    setListing((current) => current + 1);
    setBrowsing(change);
    setQuery("");
    setSearch("");
    model.close();
  };
  useEffect(() => () => model.clear(), [model]);
  useEffect(() => {
    let active = true;
    void run(async () => {
      const { category: kept, ...rest } = await browsingMemory.restore(
        "books",
        defaultBookFilters,
        bookSortLabels,
      );
      if (!active) return;
      setCategory(kept);
      setBrowsing(rest);
      setRestored(true);
    });
    return () => {
      active = false;
    };
  }, [browsingMemory, run]);
  useEffect(() => {
    if (restored)
      browsingMemory.remember("books", { ...defaultBookFilters, category, ...browsing });
  }, [browsingMemory, restored, category, browsing]);
  useEffect(() => {
    if (!initialBook) return;
    void run(async () => {
      await model.select(initialBook);
      const opened = model.getSnapshot().selected;
      if (!openReader || opened?.book.id !== initialBook) return;
      const file = preferredFile(
        opened,
        preferredLanguage(opened, deviceLanguages),
        androidReadable,
      );
      if (file) setReading(file.id);
    });
  }, [model, run, initialBook, openReader]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    if (!restored) return;
    void run(async () => {
      await Promise.all([
        model.refresh(search, { ...defaultBookFilters, category, ...browsing }),
        model.loadFacets(category, ""),
        model.loadReading(category).finally(() => setShelved(category)),
      ]);
    });
  }, [model, run, restored, category, search, browsing]);
  const selected = state.selected;
  const read = (file: string) =>
    readRemotely && selected ? void run(() => readRemotely(selected.book.id)) : setReading(file);
  const file = selected?.files.find((entry) => entry.id === reading) ?? null;
  const language = !selected
    ? null
    : chosenLanguage && selected.book.languages.includes(chosenLanguage)
      ? chosenLanguage
      : preferredLanguage(selected, deviceLanguages);
  const readable = selected ? readableFiles(selected, language, androidReadable) : [];
  const primary = selected ? preferredFile(selected, language, androidReadable) : null;
  const back =
    returnTo && listing === 0 ? returnTo : { label: "Back to books", action: () => model.close() };
  useBack(back.action, Boolean(selected));
  const reload = async () => {
    await Promise.all([
      model.refresh(search, { ...defaultBookFilters, category, ...browsing }),
      model.loadFacets(category, ""),
      model.loadReading(category),
    ]);
  };
  const pullRefresh = usePullToRefresh(run, reload);
  const endless = useEndlessList(
    Boolean(state.cursor || state.seriesCursor),
    disabled,
    () => void run(() => model.more()),
  );
  function openedBook() {
    if (selected && file)
      return (
        <BookReader
          key={file.id}
          api={api}
          book={selected.book}
          file={file}
          editions={bookEditions(selected, androidReadable)}
          rightToLeft={selected.rightToLeft}
          onProgress={(progress) => model.updateProgress(selected.book.id, progress)}
          onEdition={(edition) => {
            setChosenLanguage(
              selected.files.find((entry) => entry.id === edition)?.language ?? null,
            );
            setReading(edition);
          }}
          onClose={() => setReading(null)}
        />
      );
    if (selected) {
      const book = selected.book;
      const percent = readingPercent(book.progress);
      const facts = [
        book.year ? String(book.year) : null,
        selected.pages ? `${selected.pages} pages` : null,
        book.languages.length === 1 ? languageName(book.languages[0]) || book.languages[0] : null,
      ].filter(Boolean);
      return (
        <FlatList
          removeClippedSubviews={!Platform.isTV}
          {...pageScroll}
          key={columns}
          numColumns={columns}
          {...gridWindow}
          data={selected.volumes.length > 1 ? selected.volumes : []}
          keyExtractor={(volume) => volume.id}
          ListHeaderComponent={
            <>
              <View style={styles.row}>
                <Button
                  icon="back"
                  preferredFocus={!primary}
                  title={back.label}
                  action={back.action}
                />
              </View>
              <MediaHero
                api={api}
                artwork={book.artwork}
                title={book.title}
                overview={selected.overview ? plainOverview(selected.overview) : undefined}
              >
                {(book.authors.length > 0 || book.series) && (
                  <View style={styles.row}>
                    {book.authors.map((author) => (
                      <Button
                        key={author}
                        title={author}
                        icon="users"
                        disabled={disabled}
                        action={() => browse({ author })}
                      />
                    ))}
                    {book.series && (
                      <Button
                        title={[book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")}
                        icon="book"
                        disabled={disabled}
                        action={() => browse({ series: book.series!, sort: "series" })}
                      />
                    )}
                  </View>
                )}
                {book.genres.length > 0 && (
                  <ChipRow>
                    {book.genres.slice(0, 12).map((genre) => (
                      <Chip
                        key={genre}
                        title={genre}
                        disabled={disabled}
                        action={() => browse({ genres: [genre] })}
                      />
                    ))}
                  </ChipRow>
                )}
                {facts.length > 0 && (
                  <Text style={{ color: theme.colors.muted }}>{facts.join(" · ")}</Text>
                )}
                {book.languages.length > 1 && (
                  <View style={styles.row}>
                    {book.languages.map((code) => (
                      <Button
                        key={code}
                        title={languageName(code) || code}
                        selected={code === language}
                        action={() => setChosenLanguage(code)}
                      />
                    ))}
                  </View>
                )}
                <View style={styles.row}>
                  {primary && (
                    <Button
                      primary
                      preferredFocus
                      title={
                        percent === null || percent === 0
                          ? "Read"
                          : percent === 100
                            ? "Read again"
                            : `Continue · ${percent}%`
                      }
                      disabled={disabled}
                      action={() => read(primary.id)}
                    />
                  )}
                  {readable
                    .filter((entry) => entry.id !== primary?.id)
                    .map((entry) => (
                      <Button
                        key={entry.id}
                        title={`Read ${bookFormatLabel(entry.format)}`}
                        disabled={disabled}
                        action={() => read(entry.id)}
                      />
                    ))}
                  <TitleStateButtons
                    type="book"
                    favorite={book.favorite}
                    watched={percent === 100}
                    started={percent !== null && percent > 0}
                    disabled={disabled}
                    onFavorite={(favorite) => void run(() => model.setFavorite(book, favorite))}
                    onWatched={(finished) => void run(() => model.markFinished(book, finished))}
                  />
                </View>
                {readable.length === 0 && (
                  <Text style={{ color: theme.colors.muted }}>
                    {selected.files.length > 0
                      ? `Available as ${selected.files.map((entry) => bookFormatLabel(entry.format)).join(", ")}. Read it in the browser app.`
                      : "Not on disk"}
                  </Text>
                )}
              </MediaHero>
              {state.related.length > 0 && book.authors[0] && (
                <>
                  <Text accessibilityRole="header" style={styles.heading}>
                    More by {book.authors[0]}
                  </Text>
                  <BookShelf
                    books={state.related}
                    render={(other) => (
                      <MediaPoster
                        api={api}
                        icon="book"
                        artwork={other.artwork}
                        title={other.title}
                        meta={meta(other)}
                        width={shelfWidth}
                        open={() => void run(() => model.select(other.id))}
                        actions={() => actions(other)}
                      />
                    )}
                  />
                </>
              )}
              {selected.volumes.length > 1 && <Text style={styles.heading}>{book.series}</Text>}
            </>
          }
          renderItem={({ item }) => (
            <MediaPoster
              api={api}
              icon="book"
              artwork={item.artwork}
              title={item.title}
              meta={meta(item)}
              columns={columns}
              disabled={item.id === book.id}
              open={() => void run(() => model.select(item.id))}
              actions={() => actions(item)}
            />
          )}
        />
      );
    }
    return null;
  }
  const detail = openedBook();
  const categories = state.facets.categories;
  const filters: BookFilters = { ...defaultBookFilters, category, ...browsing };
  const active = activeBookFilterCount(filters);
  const showSeries = filters.view === "series" && !filters.series;
  const settled = shelved === category;
  const rows: Row[] = !settled
    ? []
    : showSeries
      ? state.series.map((series) => ({ type: "series" as const, series }))
      : state.books.map((book) => ({ type: "book" as const, book }));
  const apply = (change: Partial<BookFilters>) =>
    setBrowsing((current) => ({ ...current, ...change }));
  const clear = () =>
    setBrowsing((current) => ({
      ...(current.sort ? { sort: current.sort } : {}),
      ...(current.view ? { view: current.view } : {}),
    }));
  const filtered = Boolean(search) || active > 0;
  const list = !libraries ? (
    <Loading label="Loading books" />
  ) : (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      {...memory}
      refreshControl={pullRefresh}
      key={columns}
      numColumns={columns}
      {...gridWindow}
      data={rows}
      keyExtractor={(row) => (row.type === "book" ? row.book.id : `series:${row.series.name}`)}
      {...endless}
      ListHeaderComponent={
        <>
          <PageHeading
            title="Books"
            tabs={
              categories.length > 1 && (
                <Tabs
                  options={[
                    ["", "All"],
                    ...categories.map(
                      (entry) => [entry.category, bookCategoryLabels[entry.category]] as const,
                    ),
                  ]}
                  value={category}
                  change={(value) => {
                    setBrowsing((current) => ({
                      ...(current.sort ? { sort: current.sort } : {}),
                      ...(current.view ? { view: current.view } : {}),
                    }));
                    setCategory(value);
                  }}
                />
              )
            }
          >
            {findBooks && <Button icon="discover" title="Find books" action={findBooks} />}
            {admin && (
              <ManageLibraries
                api={api}
                libraries={libraries}
                library=""
                run={run}
                manage={manageLibraries}
              />
            )}
          </PageHeading>
          <BookBrowsing
            filters={filters}
            query={state.query}
            facets={state.facets}
            active={active}
            disabled={disabled}
            apply={apply}
            clear={clear}
            search={
              <SearchField
                style={{ flex: 1, minWidth: 200, maxWidth: 480 }}
                accessibilityLabel="Search books"
                placeholder="Titles, authors or series"
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
              />
            }
          />
          {settled && !filtered && state.reading.length > 0 && (
            <>
              <Text accessibilityRole="header" style={[styles.section, { marginBottom: 8 }]}>
                Continue reading
              </Text>
              <BookShelf
                books={state.reading}
                render={(book) => (
                  <MediaPoster
                    api={api}
                    icon="book"
                    artwork={book.artwork}
                    title={book.title}
                    meta={meta(book)}
                    width={shelfWidth}
                    open={() => void run(() => model.select(book.id))}
                    actions={() => actions(book)}
                  />
                )}
              />
            </>
          )}
        </>
      }
      ListEmptyComponent={
        state.loading || !settled ? (
          <Loading label="Loading books" />
        ) : state.failed ? (
          <LoadFailed retry={() => void run(reload)} />
        ) : (
          <EmptyCatalog
            title={filtered ? "No matching books" : showSeries ? "No series yet" : "No books yet"}
            clear={
              filtered
                ? () => {
                    setQuery("");
                    setSearch("");
                    clear();
                  }
                : undefined
            }
          >
            {!filtered && !showSeries && (
              <Text style={styles.text}>
                {admin
                  ? "Add a folder of type Books, Comics or Manga to a library in Settings."
                  : "Ask an administrator for library access."}
              </Text>
            )}
          </EmptyCatalog>
        )
      }
      renderItem={({ item: row }) =>
        row.type === "book" ? (
          <MediaPoster
            api={api}
            icon="book"
            artwork={row.book.artwork}
            title={row.book.title}
            meta={meta(row.book)}
            watched={readingPercent(row.book.progress) === 100}
            columns={columns}
            open={() => void run(() => model.select(row.book.id))}
            actions={() => actions(row.book)}
          />
        ) : (
          <MediaPoster
            api={api}
            icon="book"
            artwork={row.series.artwork}
            title={row.series.name}
            meta={seriesMeta(row.series)}
            watched={row.series.finished === row.series.volumes}
            progress={
              row.series.finished > 0 ? row.series.finished / row.series.volumes : undefined
            }
            columns={columns}
            disabled={disabled}
            open={() => apply({ view: "titles", series: row.series.name })}
          />
        )
      }
    />
  );
  return (
    <>
      <KeptScreen key={listing} active={!detail}>
        {list}
      </KeptScreen>
      {detail}
    </>
  );
}
