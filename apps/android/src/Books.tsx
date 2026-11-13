import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, Platform, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Book, BookCategory } from "@foxytail/contracts";
import {
  Books as Model,
  bookByline,
  bookCategoryLabels,
  bookEditions,
  bookFormatLabel,
  defaultBookFilters,
  languageName,
  languageTag,
  preferredFile,
  preferredLanguage,
  readableFiles,
  readingPercent,
  volumeLabel,
  type BookFilters,
} from "@foxytail/features";
import { Text } from "./ThemedText";
import {
  focusScrollEdge,
  listEndPadding,
  Button,
  Chip,
  ChipRow,
  SearchField,
  useStyles,
} from "./controls";
import { PageHeading, Tabs } from "./PageHeading";
import { MediaHero, MediaPoster, usePosterColumns, usePosterWidth } from "./MediaPoster";
import { useTheme } from "./ThemeProvider";
import { BookReader, androidReadable } from "./books/BookReader";
import { TitleStateButtons } from "./TitleStateButtons";
import { useBack, type ReturnTo } from "./useBack";
import { usePullToRefresh } from "./usePullToRefresh";

const deviceLanguages = [languageTag(Intl.DateTimeFormat().resolvedOptions().locale)];

function meta(book: Book) {
  const percent = readingPercent(book.progress);
  return [
    bookByline(book) || bookCategoryLabels[book.category],
    percent !== null && percent > 0 ? (percent === 100 ? "Finished" : `${percent}% read`) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function Books({
  api,
  run,
  initialBook,
  returnTo,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  initialBook?: string | null;
  returnTo?: ReturnTo;
}) {
  const styles = useStyles();
  const { theme } = useTheme();
  const grid = usePosterColumns();
  const shelfWidth = usePosterWidth();
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [category, setCategory] = useState<BookCategory | "">("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  const [chosenLanguage, setChosenLanguage] = useState<string | null>(null);
  const [browsing, setBrowsing] = useState<Partial<BookFilters>>({});
  const disabled = state.loading || state.busy;
  const browse = (change: Partial<BookFilters>) => {
    setBrowsing(change);
    setQuery("");
    setSearch("");
    model.close();
  };
  useEffect(() => () => model.clear(), [model]);
  useEffect(() => {
    if (initialBook) void run(() => model.select(initialBook));
  }, [model, run, initialBook]);
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 350);
    return () => clearTimeout(timer);
  }, [query]);
  useEffect(() => {
    void run(async () => {
      await Promise.all([
        model.refresh(search, { ...defaultBookFilters, category, ...browsing }),
        model.loadFacets(category, ""),
        model.loadReading(category),
      ]);
    });
  }, [model, run, category, search, browsing]);
  const selected = state.selected;
  const file = selected?.files.find((entry) => entry.id === reading) ?? null;
  const language = !selected
    ? null
    : chosenLanguage && selected.book.languages.includes(chosenLanguage)
      ? chosenLanguage
      : preferredLanguage(selected, deviceLanguages);
  const readable = selected ? readableFiles(selected, language, androidReadable) : [];
  const primary = selected ? preferredFile(selected, language, androidReadable) : null;
  const back =
    returnTo && selected?.book.id === initialBook
      ? returnTo
      : { label: "Back to books", action: () => model.close() };
  useBack(back.action, Boolean(selected));
  const pullRefresh = usePullToRefresh(run, () =>
    Promise.all([
      model.refresh(search, { ...defaultBookFilters, category, ...browsing }),
      model.loadFacets(category, ""),
      model.loadReading(category),
    ]),
  );
  if (selected && file)
    return (
      <BookReader
        key={file.id}
        api={api}
        book={selected.book}
        file={file}
        editions={bookEditions(selected, androidReadable)}
        rightToLeft={selected.right_to_left}
        onProgress={(progress) => model.updateProgress(selected.book.id, progress)}
        onEdition={(edition) => {
          setChosenLanguage(selected.files.find((entry) => entry.id === edition)?.language ?? null);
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
        fadingEdgeLength={focusScrollEdge}
        contentContainerStyle={{ paddingBottom: listEndPadding }}
        key={grid.columns}
        numColumns={grid.columns}
        onLayout={grid.onLayout}
        {...grid.window}
        data={selected.volumes.length > 1 ? selected.volumes : []}
        keyExtractor={(volume) => volume.id}
        ListHeaderComponent={
          <>
            <Button title={back.label} action={back.action} />
            <MediaHero
              api={api}
              artwork={book.artwork}
              title={book.title}
              overview={selected.overview ?? undefined}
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
                <View style={styles.row}>
                  {book.genres.slice(0, 12).map((genre) => (
                    <Button
                      key={genre}
                      title={genre}
                      disabled={disabled}
                      action={() => browse({ genres: [genre] })}
                    />
                  ))}
                </View>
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
                    action={() => setReading(primary.id)}
                  />
                )}
                {readable
                  .filter((entry) => entry.id !== primary?.id)
                  .map((entry) => (
                    <Button
                      key={entry.id}
                      title={`Read ${bookFormatLabel(entry.format)}`}
                      disabled={disabled}
                      action={() => setReading(entry.id)}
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
                <ScrollView horizontal contentContainerStyle={{ gap: 12 }}>
                  {state.related.map((other) => (
                    <MediaPoster
                      key={other.id}
                      api={api}
                      artwork={other.artwork}
                      title={other.title}
                      meta={meta(other)}
                      width={shelfWidth}
                      open={() => void run(() => model.select(other.id))}
                    />
                  ))}
                </ScrollView>
              </>
            )}
            {selected.volumes.length > 1 && <Text style={styles.heading}>{book.series}</Text>}
          </>
        }
        renderItem={({ item }) => (
          <MediaPoster
            api={api}
            artwork={item.artwork}
            title={item.title}
            meta={meta(item)}
            columns={grid.columns}
            disabled={item.id === book.id}
            open={() => void run(() => model.select(item.id))}
          />
        )}
      />
    );
  }
  const categories = state.facets.categories;
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      fadingEdgeLength={focusScrollEdge}
      contentContainerStyle={{ paddingBottom: listEndPadding }}
      refreshControl={pullRefresh}
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      {...grid.window}
      data={state.books}
      keyExtractor={(book) => book.id}
      onEndReachedThreshold={1.5}
      onEndReached={() => {
        if (state.cursor && !disabled) void run(() => model.more());
      }}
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
                    setBrowsing({});
                    setCategory(value);
                  }}
                />
              )
            }
          />
          <SearchField
            style={{ maxWidth: 480 }}
            accessibilityLabel="Search books"
            placeholder="Titles, authors or series"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {Object.keys(browsing).length > 0 && (
            <ChipRow>
              {[
                browsing.author,
                browsing.series,
                ...(browsing.genres ?? []),
                browsing.publisher,
                browsing.year ? String(browsing.year) : null,
                browsing.language ? languageName(browsing.language) || browsing.language : null,
              ]
                .filter((value): value is string => Boolean(value))
                .map((value) => (
                  <Chip
                    key={value}
                    title={value}
                    label={`Remove ${value}`}
                    icon="close"
                    selected
                    disabled={disabled}
                    action={() => setBrowsing({})}
                  />
                ))}
            </ChipRow>
          )}
          {!search && state.reading.length > 0 && (
            <>
              <Text
                accessibilityRole="header"
                style={[styles.section, { marginTop: 12, marginBottom: 8 }]}
              >
                Continue reading
              </Text>
              <ScrollView horizontal>
                {state.reading.map((book) => (
                  <View key={book.id} style={{ width: Platform.isTV ? 156 : 140 }}>
                    <MediaPoster
                      api={api}
                      artwork={book.artwork}
                      title={book.title}
                      meta={meta(book)}
                      columns={1}
                      open={() => void run(() => model.select(book.id))}
                    />
                  </View>
                ))}
              </ScrollView>
            </>
          )}
          {!state.loading && state.books.length === 0 && (
            <Text style={[styles.text, { marginVertical: 24 }]}>
              {search ? "No matching books" : "No books yet"}
            </Text>
          )}
        </>
      }
      renderItem={({ item }) => (
        <MediaPoster
          api={api}
          artwork={item.artwork}
          title={item.title}
          meta={meta(item)}
          columns={grid.columns}
          open={() => void run(() => model.select(item.id))}
        />
      )}
    />
  );
}
