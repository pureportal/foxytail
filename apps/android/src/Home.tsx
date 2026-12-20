import { useEffect, useState, type ReactElement } from "react";
import { FlatList, Pressable, ScrollView, ToastAndroid, View, Platform } from "react-native";
import {
  add_favorite,
  mark_watched,
  remove_favorite,
  save_watchlist_entry,
  type Api,
} from "@foxytail/sdk";
import type { Book, Identity, Item, RequestSummary } from "@foxytail/contracts";
import {
  cachedHome,
  itemPosterIcon,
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
  type StatefulTitle,
  type TitleStateChoice,
  type TitleTarget,
} from "@foxytail/features";
import { themeMetrics } from "@foxytail/design";
import { Button, pageScroll, IconButton, SearchField } from "./controls";
import { CatalogSearch } from "./CatalogSearch";
import { EmptyCatalog } from "./EmptyCatalog";
import { MediaPoster, usePosterWidth, type PosterAction } from "./MediaPoster";
import { bookActions } from "./catalogActions";
import { MetadataEditor } from "./metadata/MetadataEditor";
import { ContinueWatching } from "./ContinueWatching";
import { Icon, type IconName } from "./Icon";
import { useListMemory } from "./useListMemory";
import { FocusRow, useScrollAnchors, type RowAnchor } from "./FocusRow";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";
import type { NativeTab } from "./Navigation";
import { usePullToRefresh } from "./usePullToRefresh";
import { useForegroundReturn } from "./useForegroundReturn";
import { AppTile } from "./launcher/AppTile";
import { AppsDialog } from "./launcher/AppsDialog";
import { launchApp, useLauncher } from "./launcher/launcherStore";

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
  const { theme } = useTheme();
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
        borderRadius: themeMetrics(theme).radius,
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

function RequestStatus({
  summary,
  open,
  anchor,
}: {
  summary: RequestSummary;
  open: () => void;
  anchor: RowAnchor;
}) {
  if (summary.active + summary.attention + summary.approval === 0) return null;
  return (
    <View onLayout={anchor.onLayout} style={{ marginBottom: 28 }}>
      <FocusRow anchor={anchor.anchor}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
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
      </FocusRow>
    </View>
  );
}

function Shelf<Entry extends { id: string }>({
  title,
  entries,
  more,
  render,
  anchor,
}: {
  title: string;
  entries: Entry[];
  more?: { label: string; action: () => void };
  render: (entry: Entry) => ReactElement;
  anchor: RowAnchor;
}) {
  return (
    <View onLayout={anchor.onLayout} style={{ marginBottom: 24 }}>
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
      <FocusRow anchor={anchor.anchor}>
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
      </FocusRow>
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
  if (choice.kind === "watched")
    return mark_watched(api, { id: item.id }, { watched: choice.value });
  return choice.value ? add_favorite(api, { id: item.id }) : remove_favorite(api, { id: item.id });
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
  openFranchise,
  show,
  ask,
}: {
  api: Api;
  identity: Identity;
  query: string;
  onQuery: (query: string) => void;
  run: Run;
  play: (item: Item) => Promise<void>;
  playSeries: (series: string) => Promise<void>;
  open: (target: TitleTarget) => void;
  openFranchise: (id: string) => void;
  show: (tab: NativeTab) => void;
  ask?: (question: string) => void;
}) {
  const posterWidth = usePosterWidth();
  const memory = useListMemory<Item>("home");
  const anchors = useScrollAnchors();
  const { pinnedApps } = useLauncher();
  const [browsingApps, setBrowsingApps] = useState(false);
  const launcher = Platform.isTV && !identity.child;
  const [content, setContent] = useState<HomeContent | null>(() =>
    cachedHome(api, { requests: !identity.child }),
  );
  const [version, setVersion] = useState(0);
  useForegroundReturn(() => setVersion((value) => value + 1));
  const [editing, setEditing] = useState<Item | null>(null);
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
  const change = (work: () => Promise<unknown>) =>
    void run(async () => {
      await work();
      setVersion((value) => value + 1);
    });
  const openItem = (item: Item, target: TitleTarget) => {
    memory.remember(item.id);
    open(target);
  };
  const itemActions = (item: Item, target: TitleTarget | null): PosterAction[] => {
    const playable = !titleOnly(target);
    const watchTarget =
      target?.type === "movie" || target?.type === "series"
        ? { type: target.type, id: target.id }
        : null;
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
      ...(watchTarget
        ? [
            {
              title: item.watchlisted ? "Remove from watchlist" : "Add to watchlist",
              action: () =>
                change(async () => {
                  const saved = !item.watchlisted;
                  await save_watchlist_entry(api, { target: watchTarget, saved });
                  ToastAndroid.show(
                    saved ? "Added to watchlist" : "Removed from watchlist",
                    ToastAndroid.SHORT,
                  );
                }),
            },
          ]
        : []),
      ...(identity.admin ? [{ title: "Edit metadata", action: () => setEditing(item) }] : []),
    ];
  };
  const poster = (item: Item) => {
    const target = itemTitle(item);
    return (
      <MediaPoster
        api={api}
        artwork={item.artwork}
        icon={itemPosterIcon(item)}
        title={item.parentTitle ?? item.title}
        meta={itemMeta(item)}
        watched={target?.type === "movie" && item.watched === true}
        unavailable={target?.type !== "release" && item.available === false}
        progress={
          titleOnly(target) || item.watched
            ? undefined
            : (item.position ?? 0) / (item.duration || 1)
        }
        width={posterWidth}
        open={target ? () => openItem(item, target) : undefined}
        {...memory.focusProps(item.id)}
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
          placeholder="Search titles"
          returnKeyType="search"
          onSubmitEditing={() => setResultFocus(true)}
        />
        {ask && <IconButton icon="sparkles" label="Ask AI" action={() => show("ask")} />}
      </View>
      {searching ? (
        <CatalogSearch
          api={api}
          query={query}
          run={run}
          focusResults={resultFocus}
          resultsFocused={() => setResultFocus(false)}
          open={open}
          openFranchise={openFranchise}
          ask={ask}
          discover={identity.child ? undefined : { identity, openRequests: () => show("requests") }}
        />
      ) : (
        <ScrollView ref={anchors.scroll} {...pageScroll} refreshControl={pullRefresh}>
          {launcher && pinnedApps.length > 0 && (
            <Shelf
              title="Apps"
              entries={pinnedApps.map((app) => ({ id: app.package, app }))}
              more={{ label: "All apps", action: () => setBrowsingApps(true) }}
              anchor={anchors.row("apps")}
              render={({ app }) => (
                <View style={{ padding: 6 }}>
                  <AppTile
                    app={app}
                    width={posterWidth * 1.6}
                    action={() => launchApp(app.package)}
                  />
                </View>
              )}
            />
          )}
          {content?.requests && (
            <RequestStatus
              summary={content.requests}
              open={() => show("requests")}
              anchor={anchors.row("requests")}
            />
          )}
          <ContinueWatching
            api={api}
            version={version}
            run={run}
            anchor={anchors.row("continue")}
            play={(item) =>
              void run(() => (item.seriesId ? playSeries(item.seriesId) : play(item)))
            }
          />
          {content && content.reading.length > 0 && (
            <Shelf
              title="Continue reading"
              entries={content.reading}
              anchor={anchors.row("reading")}
              render={(book) => (
                <MediaPoster
                  api={api}
                  icon="book"
                  artwork={book.artwork}
                  title={book.title}
                  meta={bookMeta(book)}
                  progress={(readingPercent(book.progress) ?? 0) / 100}
                  width={posterWidth}
                  open={() => open({ type: "book", id: book.id })}
                  actions={() =>
                    bookActions({
                      run,
                      open: () => open({ type: "book", id: book.id }),
                      state: {
                        favorite: book.favorite,
                        watched: readingPercent(book.progress) === 100,
                        started: true,
                        setFavorite: async (favorite) => {
                          await setTitleFavorite(api, { type: "book", id: book.id }, favorite);
                          setVersion((value) => value + 1);
                        },
                        setWatched: async (finished) => {
                          await setTitleWatched(api, { type: "book", id: book.id }, finished);
                          setVersion((value) => value + 1);
                        },
                      },
                    })
                  }
                />
              )}
            />
          )}
          {content?.shelves.map((shelf) => (
            <Shelf
              key={shelf.section}
              anchor={anchors.row(shelf.section)}
              title={shelfTitles[shelf.section].title}
              entries={shelf.items}
              more={{
                label: `See all ${shelfTitles[shelf.section].tab}`,
                action: () => show(shelfTitles[shelf.section].tab),
              }}
              render={poster}
            />
          ))}
          {empty && (
            <EmptyCatalog title="Your library is empty">
              {identity.admin && (
                <Button icon="plus" title="Add a library" action={() => show("settings")} />
              )}
            </EmptyCatalog>
          )}
        </ScrollView>
      )}
      {browsingApps && <AppsDialog close={() => setBrowsingApps(false)} />}
      {editing && (
        <MetadataEditor
          api={api}
          item={editing}
          run={run}
          onArtworkChange={async () => setVersion((current) => current + 1)}
          onSaved={async () => setVersion((current) => current + 1)}
          onClose={() => setEditing(null)}
        />
      )}
    </View>
  );
}
