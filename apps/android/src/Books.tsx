import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, Platform, ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Book, BookCategory } from "@foxytail/contracts";
import {
  Books as Model,
  bookByline,
  bookCategoryLabels,
  bookFormatLabel,
  defaultBookFilters,
  languageName,
  readingPercent,
  volumeLabel,
} from "@foxytail/features";
import { Text } from "./ThemedText";
import { Button, Input, useStyles } from "./controls";
import { MediaHero, MediaPoster, usePosterColumns } from "./MediaPoster";
import { useTheme } from "./ThemeProvider";
import { BookReader, androidReadable } from "./books/BookReader";
import { useBack, type ReturnTo } from "./useBack";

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
  const model = useMemo(() => new Model(api), [api]);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [category, setCategory] = useState<BookCategory | "">("");
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [reading, setReading] = useState<string | null>(null);
  const disabled = state.loading || state.busy;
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
        model.refresh(search, { ...defaultBookFilters, category }),
        model.loadFacets(category, ""),
        model.loadReading(category),
      ]);
    });
  }, [model, run, category, search]);
  const selected = state.selected;
  const file = selected?.files.find((entry) => entry.id === reading) ?? null;
  const readable = selected?.files.filter(androidReadable) ?? [];
  const back =
    returnTo && selected?.book.id === initialBook
      ? returnTo
      : { label: "Back to books", action: () => model.close() };
  useBack(back.action, Boolean(selected));
  if (selected && file)
    return (
      <BookReader
        api={api}
        book={selected.book}
        file={file}
        rightToLeft={selected.right_to_left}
        onProgress={(progress) => model.updateProgress(selected.book.id, progress)}
        onClose={() => setReading(null)}
      />
    );
  if (selected) {
    const book = selected.book;
    const percent = readingPercent(book.progress);
    const facts = [
      book.year ? String(book.year) : null,
      selected.pages ? `${selected.pages} pages` : null,
      book.language ? languageName(book.language) || book.language : null,
    ].filter(Boolean);
    return (
      <FlatList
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
              {book.authors.length > 0 && (
                <Text style={[styles.text, { fontWeight: "600" }]}>{book.authors.join(", ")}</Text>
              )}
              {book.series && (
                <Text style={{ color: theme.colors.muted }}>
                  {[book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")}
                </Text>
              )}
              {facts.length > 0 && (
                <Text style={{ color: theme.colors.muted }}>{facts.join(" · ")}</Text>
              )}
              <View style={styles.row}>
                {readable[0] && (
                  <Button
                    primary
                    title={
                      percent === null || percent === 0
                        ? "Read"
                        : percent === 100
                          ? "Read again"
                          : `Continue · ${percent}%`
                    }
                    disabled={disabled}
                    action={() => setReading(readable[0]!.id)}
                  />
                )}
                {readable.slice(1).map((entry) => (
                  <Button
                    key={entry.id}
                    title={`Read ${bookFormatLabel(entry.format)}`}
                    disabled={disabled}
                    action={() => setReading(entry.id)}
                  />
                ))}
                <Button
                  title={percent === 100 ? "Mark as unread" : "Mark as finished"}
                  disabled={disabled}
                  action={() => void run(() => model.markFinished(book, percent !== 100))}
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
            disabled={disabled || item.id === book.id}
            open={() => void run(() => model.select(item.id))}
          />
        )}
      />
    );
  }
  const categories = state.facets.categories;
  return (
    <FlatList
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
          <Text style={styles.heading}>Books</Text>
          {categories.length > 1 && (
            <ScrollView horizontal contentContainerStyle={{ gap: 8, paddingVertical: 4 }}>
              <Button title="All" selected={!category} action={() => setCategory("")} />
              {categories.map((entry) => (
                <Button
                  key={entry.category}
                  title={bookCategoryLabels[entry.category]}
                  selected={category === entry.category}
                  action={() => setCategory(entry.category)}
                />
              ))}
            </ScrollView>
          )}
          <Input
            accessibilityLabel="Search books"
            placeholder="Titles, authors or series"
            value={query}
            onChangeText={setQuery}
            returnKeyType="search"
          />
          {!search && state.reading.length > 0 && (
            <>
              <Text style={[styles.heading, { fontSize: Platform.isTV ? 24 : 20 }]}>
                Continue reading
              </Text>
              <ScrollView horizontal>
                {state.reading.map((book) => (
                  <View key={book.id} style={{ width: Platform.isTV ? 200 : 140 }}>
                    <MediaPoster
                      api={api}
                      artwork={book.artwork}
                      title={book.title}
                      meta={meta(book)}
                      columns={1}
                      disabled={disabled}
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
          disabled={disabled}
          open={() => void run(() => model.select(item.id))}
        />
      )}
    />
  );
}
