import { useEffect, useMemo, useState, useSyncExternalStore, type ReactElement } from "react";
import { FlatList, Pressable, ScrollView, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Book, Identity, Item } from "@foxytail/contracts";
import {
  Catalog,
  itemTitle,
  loadHome,
  readingPercent,
  requestGroupLabels,
  setTitleFavorite,
  setTitleWatched,
  titleStateChoices,
  titleTargetLabels,
  volumeLabel,
  type HomeContent,
  type HomeShelf,
  type RequestSummary,
  type StatefulTitle,
  type TitleStateChoice,
  type TitleTarget,
} from "@foxytail/features";
import { themeMetrics } from "@foxytail/design";
import { focusScrollEdge, listEndPadding, SearchField, useStyles } from "./controls";
import { MediaPoster, usePosterColumns, usePosterWidth, type PosterAction } from "./MediaPoster";
import { ArtworkDialog } from "./ArtworkEditor";
import { ContinueWatching } from "./ContinueWatching";
import { Icon, type IconName } from "./Icon";
import { useListMemory } from "./useListMemory";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";
import type { NativeTab } from "./Navigation";
import { usePullToRefresh } from "./usePullToRefresh";

type Run = (work: () => Promise<void>) => Promise<void>;

const shelfTitles: Record<HomeShelf["section"], { title: string; tab: NativeTab }> = {
  movies: { title: "Recently added movies", tab: "movies" },
  series: { title: "Recently added series", tab: "series" },
  music: { title: "Recently added music", tab: "music" },
  books: { title: "Recently added books", tab: "books" },
};

function itemMeta(item: Item) {
  const year = typeof item.metadata.year === "number" ? item.metadata.year : null;
  const genre = Array.isArray(item.metadata.genres)
    ? item.metadata.genres.find((value): value is string => typeof value === "string")
    : undefined;
  return [year, genre].filter(Boolean).join(" · ") || undefined;
}

function titleOnly(target: TitleTarget | null) {
  return target !== null && target.type !== "movie";
}

function bookMeta(book: Book) {
  return book.series
    ? [book.series, volumeLabel(book.volume)].filter(Boolean).join(" · ")
    : book.authors[0];
}

function SeeAll({ label, action }: { label: string; action: () => void }) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={action}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        minHeight: 36,
        paddingLeft: 14,
        paddingRight: 10,
        borderRadius: 999,
        backgroundColor: focused ? palette.hairlineStrong : "transparent",
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineOffset: 2,
      }}
    >
      <Text style={[textStyles.label, { color: focused ? palette.text : palette.muted }]}>
        See all
      </Text>
      <Icon name="chevronRight" size={16} color={focused ? palette.text : palette.muted} />
    </Pressable>
  );
}

function StatusTile({
  icon,
  count,
  label,
  attention = false,
  open,
}: {
  icon: IconName;
  count: number;
  label: string;
  attention?: boolean;
  open: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  if (count === 0) return null;
  const tone = attention ? palette.warning : palette.accent;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${count} ${label}`}
      onPress={open}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        flexGrow: 1,
        flexBasis: 220,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        minHeight: 64,
        paddingHorizontal: 16,
        borderRadius: themeMetrics(theme).panelRadius,
        borderWidth: 1,
        borderColor: attention ? `${palette.warning}66` : palette.hairline,
        backgroundColor: focused ? palette.surfaceHover : palette.surface,
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineOffset: 2,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: themeMetrics(theme).radius,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: `${tone}2e`,
        }}
      >
        <Icon name={icon} size={20} color={tone} />
      </View>
      <Text style={{ fontSize: 26, lineHeight: 30, fontWeight: "800", color: palette.text }}>
        {count}
      </Text>
      <Text style={[textStyles.label, { flex: 1, color: palette.muted }]} numberOfLines={1}>
        {label}
      </Text>
      <Icon name="chevronRight" size={16} color={palette.muted} />
    </Pressable>
  );
}

function RequestStatus({ summary, open }: { summary: RequestSummary; open: () => void }) {
  if (summary.active + summary.attention + summary.approval === 0) return null;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 28 }}>
      <StatusTile
        icon="info"
        attention
        count={summary.attention}
        label={requestGroupLabels.attention}
        open={open}
      />
      <StatusTile
        icon="requests"
        count={summary.approval}
        label={requestGroupLabels.approval}
        open={open}
      />
      <StatusTile
        icon="download"
        count={summary.active}
        label={requestGroupLabels.active}
        open={open}
      />
    </View>
  );
}

function Shelf<Entry extends { id: string }>({
  title,
  entries,
  more,
  render,
}: {
  title: string;
  entries: Entry[];
  more?: { label: string; action: () => void };
  render: (entry: Entry) => ReactElement;
}) {
  return (
    <View style={{ marginBottom: 24 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 4,
        }}
      >
        <Text accessibilityRole="header" style={textStyles.section}>
          {title}
        </Text>
        {more && <SeeAll label={more.label} action={more.action} />}
      </View>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        horizontal
        data={entries}
        keyExtractor={(entry) => entry.id}
        showsHorizontalScrollIndicator={false}
        initialNumToRender={8}
        maxToRenderPerBatch={6}
        windowSize={5}
        style={{ marginHorizontal: -12 }}
        contentContainerStyle={{ paddingHorizontal: 6, paddingVertical: 6 }}
        renderItem={({ item }) => render(item)}
      />
    </View>
  );
}

function statefulTitle(item: Item, target: TitleTarget | null): StatefulTitle | null {
  if (target?.type === "movie" || target?.type === "series" || target?.type === "book")
    return { type: target.type, id: target.id };
  return null;
}

function stateChoices(item: Item, target: TitleTarget | null) {
  if (target?.type === "release") return [];
  const title = statefulTitle(item, target);
  const known = !title || title.type === "movie";
  return titleStateChoices(title?.type ?? "movie", {
    favorite: item.favorite === true,
    watched: known ? item.watched === true : null,
    started: known && Boolean(item.position),
  });
}

function applyChoice(api: Api, item: Item, target: TitleTarget | null, choice: TitleStateChoice) {
  const title = statefulTitle(item, target);
  if (title)
    return choice.kind === "favorite"
      ? setTitleFavorite(api, title, choice.value)
      : setTitleWatched(api, title, choice.value);
  return choice.kind === "favorite"
    ? api.request(`/api/v1/items/${item.id}/favorite`, choice.value ? "PUT" : "DELETE")
    : api.request(`/api/v1/items/${item.id}/watched`, "PUT", { watched: choice.value });
}

export function Home({
  api,
  identity,
  query,
  onQuery,
  run,
  play,
  playSeries,
  open,
  show,
}: {
  api: Api;
  identity: Identity;
  query: string;
  onQuery: (query: string) => void;
  run: Run;
  play: (item: Item) => Promise<void>;
  playSeries: (series: string) => Promise<void>;
  open: (target: TitleTarget) => void;
  show: (tab: NativeTab) => void;
}) {
  const styles = useStyles();
  const posterWidth = usePosterWidth();
  const grid = usePosterColumns();
  const catalog = useMemo(() => new Catalog(api), [api]);
  const results = useSyncExternalStore(catalog.subscribe, catalog.getSnapshot);
  const memory = useListMemory<Item>("home");
  const [content, setContent] = useState<HomeContent | null>(null);
  const [version, setVersion] = useState(0);
  const [artwork, setArtwork] = useState<Item | null>(null);
  const [resultFocus, setResultFocus] = useState(false);
  const searching = query.trim() !== "";
  useEffect(() => {
    let current = true;
    void run(async () => {
      const next = await loadHome(api, { requests: !identity.child });
      if (current) setContent(next);
    });
    return () => {
      current = false;
    };
  }, [api, run, identity.child, version]);
  useEffect(() => {
    if (!searching) return;
    const timer = setTimeout(
      () => void run(() => catalog.refresh({ query: query.trim(), group_titles: true })),
      250,
    );
    return () => {
      clearTimeout(timer);
      catalog.clear();
    };
  }, [catalog, query, searching, run]);
  const change = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work();
      setVersion((value) => value + 1);
      if (searching) await catalog.refresh({ query: query.trim(), group_titles: true });
    });
  const openItem = (item: Item, target: TitleTarget) => {
    memory.remember(item.id);
    open(target);
  };
  const itemActions = (item: Item, target: TitleTarget | null): PosterAction[] => {
    const playable = !titleOnly(target);
    return [
      ...(playable
        ? [
            {
              title: item.position && !item.watched ? "Resume" : "Play",
              disabled: item.available === false,
              action: () => void run(() => play(item)),
            },
          ]
        : []),
      ...(target
        ? [{ title: titleTargetLabels[target.type], action: () => openItem(item, target) }]
        : []),
      ...stateChoices(item, target).map((choice) => ({
        title: choice.label,
        action: () => change(() => applyChoice(api, item, target, choice)),
      })),
      ...(identity.admin
        ? [
            { title: "Artwork", action: () => setArtwork(item) },
            {
              title: "Scan library",
              action: () =>
                void run(async () => {
                  await api.request(`/api/v1/libraries/${item.library_id}/scan`, "POST");
                }),
            },
          ]
        : []),
    ];
  };
  const poster = (
    item: Item,
    layout: { width: number } | { columns: number },
    claimFocus = false,
  ) => {
    const target = itemTitle(item);
    return (
      <MediaPoster
        api={api}
        artwork={item.artwork}
        title={item.parent_title ?? item.title}
        meta={itemMeta(item)}
        progress={
          titleOnly(target) || item.watched
            ? undefined
            : (item.position ?? 0) / (item.duration || 1)
        }
        {...layout}
        open={target ? () => openItem(item, target) : undefined}
        {...memory.focusProps(item.id)}
        {...(claimFocus ? { preferredFocus: true, onFocused: () => setResultFocus(false) } : {})}
        actions={() => itemActions(item, target)}
      />
    );
  };
  const empty = content !== null && content.shelves.length === 0 && content.reading.length === 0;
  const pullRefresh = usePullToRefresh(run, async () =>
    setContent(await loadHome(api, { requests: !identity.child })),
  );
  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 16,
          marginTop: 4,
          marginBottom: 12,
        }}
      >
        <Text
          accessibilityRole="header"
          style={{ position: "absolute", width: 1, height: 1, opacity: 0 }}
        >
          Home
        </Text>
        <SearchField
          style={{ flex: 1, minWidth: 220, maxWidth: 480 }}
          value={query}
          onChangeText={onQuery}
          accessibilityLabel="Search"
          placeholder="Search library"
          returnKeyType="search"
          onSubmitEditing={() => setResultFocus(true)}
        />
      </View>
      {searching ? (
        <FlatList
          removeClippedSubviews={!Platform.isTV}
          fadingEdgeLength={focusScrollEdge}
          contentContainerStyle={{ paddingBottom: listEndPadding }}
          {...memory.listProps}
          key={grid.columns}
          numColumns={grid.columns}
          onLayout={grid.onLayout}
          {...grid.window}
          accessibilityState={{ busy: results.loading }}
          data={results.items}
          keyExtractor={(item) => item.id}
          onEndReachedThreshold={1.5}
          onEndReached={() => {
            if (results.nextCursor !== null && !results.loading) void run(() => catalog.more());
          }}
          ListEmptyComponent={
            results.loading ? undefined : <Text style={styles.muted}>No matching items</Text>
          }
          renderItem={({ item, index }) =>
            poster(item, { columns: grid.columns }, resultFocus && index === 0)
          }
        />
      ) : (
        <ScrollView
          contentContainerStyle={{ paddingBottom: listEndPadding }}
          refreshControl={pullRefresh}
          fadingEdgeLength={focusScrollEdge}
        >
          {content?.requests && (
            <RequestStatus summary={content.requests} open={() => show("requests")} />
          )}
          <ContinueWatching
            api={api}
            version={version}
            run={run}
            play={(item) =>
              void run(() => (item.series_id ? playSeries(item.series_id) : play(item)))
            }
          />
          {content && content.reading.length > 0 && (
            <Shelf
              title="Continue reading"
              entries={content.reading}
              render={(book) => (
                <MediaPoster
                  api={api}
                  artwork={book.artwork}
                  title={book.title}
                  meta={bookMeta(book)}
                  progress={(readingPercent(book.progress) ?? 0) / 100}
                  width={posterWidth}
                  open={() => open({ type: "book", id: book.id })}
                />
              )}
            />
          )}
          {content?.shelves.map((shelf) => (
            <Shelf
              key={shelf.section}
              title={shelfTitles[shelf.section].title}
              entries={shelf.items}
              more={{
                label: `See all ${shelfTitles[shelf.section].tab}`,
                action: () => show(shelfTitles[shelf.section].tab),
              }}
              render={(item) => poster(item, { width: posterWidth })}
            />
          ))}
          {empty && <Text style={styles.muted}>Your library is empty</Text>}
        </ScrollView>
      )}
      {artwork && (
        <ArtworkDialog
          api={api}
          kind="item"
          id={artwork.id}
          title={artwork.title}
          run={run}
          onChange={async (value) => {
            catalog.updateArtwork(artwork.id, value);
            setVersion((current) => current + 1);
          }}
          close={() => setArtwork(null)}
        />
      )}
    </View>
  );
}
