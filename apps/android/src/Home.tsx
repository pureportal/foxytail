import { useEffect, useState } from "react";
import { ScrollView, ToastAndroid, View, Platform } from "react-native";
import {
  add_favorite,
  dismiss_continue_watching,
  mark_watched,
  remove_favorite,
  save_watchlist_entry,
  type Api,
} from "@foxytail/sdk";
import type { Book, HomeRow, Identity, Item } from "@foxytail/contracts";
import {
  cachedHome,
  homeRowKey,
  homeRowLabel,
  itemPosterIcon,
  itemTitle,
  loadHome,
  readingPercent,
  setTitleFavorite,
  setTitleWatched,
  titleStateChoices,
  titleTargetLabels,
  volumeLabel,
  withoutContinueWatching,
  type HomeContent,
  type HomeRowContent,
  type StatefulTitle,
  type TitleStateChoice,
  type TitleTarget,
  type VideoQueueStart,
} from "@foxytail/features";
import { Button, pageScroll, IconButton, SearchField } from "./controls";
import { CatalogSearch } from "./CatalogSearch";
import { EmptyCatalog } from "./EmptyCatalog";
import type { MenuEntry } from "./ActionMenu";
import { MediaPoster, usePosterWidth } from "./MediaPoster";
import { bookActions } from "./catalogActions";
import { MetadataEditor } from "./metadata/MetadataEditor";
import { ContinueWatching } from "./ContinueWatching";
import { useScrollAnchors } from "./FocusRow";
import { HomeEditor } from "./HomeEditor";
import { HomeShelf } from "./HomeShelf";
import { PlayCard } from "./PlayCard";
import { RequestStatus } from "./RequestStatus";
import { Text } from "./ThemedText";
import type { NativeTab } from "./Navigation";
import { usePullToRefresh } from "./usePullToRefresh";
import { useForegroundReturn } from "./useForegroundReturn";
import { AppTile } from "./launcher/AppTile";
import { AppsDialog } from "./launcher/AppsDialog";
import { launchApp, useLauncher } from "./launcher/launcherStore";

type Run = (work: () => Promise<void>) => Promise<void>;

type ShelfRow = Exclude<HomeRow["kind"], "continue_watching" | "reading" | "new_episodes">;

const shelfTabs: Record<ShelfRow, NativeTab> = {
  movies: "movies",
  series: "series",
  music: "music",
  books: "books",
  watchlist: "collections",
  collection: "collections",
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
  openPerson,
  show,
  ask,
}: {
  api: Api;
  identity: Identity;
  query: string;
  onQuery: (query: string) => void;
  run: Run;
  play: (item: Item) => Promise<void>;
  playSeries: (series: string, from?: VideoQueueStart) => Promise<void>;
  open: (target: TitleTarget) => void;
  openFranchise: (id: string) => void;
  openPerson: (name: string) => void;
  show: (tab: NativeTab, collection?: string | null) => void;
  ask?: (question: string) => void;
}) {
  const posterWidth = usePosterWidth();
  const anchors = useScrollAnchors();
  const { loaded: appsLoaded, pinnedApps } = useLauncher();
  const [browsingApps, setBrowsingApps] = useState(false);
  const launcher = Platform.isTV && !identity.child;
  const [content, setContent] = useState<HomeContent | null>(() =>
    cachedHome(api, { requests: !identity.child }),
  );
  const [version, setVersion] = useState(0);
  useForegroundReturn(() => setVersion((value) => value + 1));
  const [editing, setEditing] = useState<Item | null>(null);
  const [arranging, setArranging] = useState(false);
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
  const itemActions = (item: Item, target: TitleTarget | null): MenuEntry[] => {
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
              icon: "play" as const,
              disabled: item.available === false,
              action: () => void run(() => play(item)),
            },
          ]
        : []),
      ...(target
        ? [
            {
              title: titleTargetLabels[target.type],
              icon: "info" as const,
              action: () => open(target),
            },
          ]
        : []),
      ...stateChoices(item, target).map((choice): MenuEntry => ({
        title: choice.label,
        icon: choice.kind === "favorite" ? "favorite" : choice.value ? "check" : "replay",
        action: () => change(() => applyChoice(api, item, target, choice)),
      })),
      ...(watchTarget
        ? [
            {
              title: item.watchlisted ? "Remove from watchlist" : "Add to watchlist",
              icon: "watchlist" as const,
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
      ...(identity.admin
        ? [
            {
              title: "Edit metadata",
              icon: "edit" as const,
              action: () => setEditing(item),
            },
          ]
        : []),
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
        open={target ? () => open(target) : undefined}
        actions={() => itemActions(item, target)}
      />
    );
  };
  const playEpisode = (item: Item) =>
    void run(() =>
      item.seriesId && item.episodeId
        ? playSeries(item.seriesId, { startEpisodeId: item.episodeId })
        : play(item),
    );
  const bookPoster = (book: Book) => (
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
  );
  const dismiss = (item: Item) =>
    void run(async () => {
      setContent((current) => current && withoutContinueWatching(current, item.id));
      try {
        await dismiss_continue_watching(api, { id: item.id });
      } finally {
        setVersion((value) => value + 1);
      }
    });
  const homeRow = ({ row, items, books }: HomeRowContent, index: number) => {
    const key = homeRowKey(row);
    const anchor = anchors.row(key);
    switch (row.kind) {
      case "continue_watching":
        return (
          <ContinueWatching
            key={key}
            api={api}
            items={items}
            leading={index === 0}
            anchor={anchor}
            open={open}
            dismiss={dismiss}
            play={(item) =>
              void run(() => (item.seriesId ? playSeries(item.seriesId) : play(item)))
            }
          />
        );
      case "reading":
        return (
          <HomeShelf
            key={key}
            title={homeRowLabel(row)}
            entries={books}
            anchor={anchor}
            render={bookPoster}
          />
        );
      case "new_episodes":
        return (
          <HomeShelf
            key={key}
            title={homeRowLabel(row)}
            entries={items}
            anchor={anchor}
            render={(item) => (
              <View style={{ padding: 6 }}>
                <PlayCard
                  api={api}
                  item={item}
                  playLabel="Play"
                  play={playEpisode}
                  actions={({ seriesId }) =>
                    seriesId
                      ? [
                          {
                            title: titleTargetLabels.series,
                            icon: "series",
                            action: () => open({ type: "series", id: seriesId }),
                          },
                        ]
                      : []
                  }
                />
              </View>
            )}
          />
        );
      default:
        return (
          <HomeShelf
            key={key}
            title={homeRowLabel(row)}
            entries={items}
            anchor={anchor}
            more={{
              label: `See all ${homeRowLabel(row)}`,
              action: () =>
                show(
                  shelfTabs[row.kind as ShelfRow],
                  row.kind === "watchlist" ? row.kind : row.collectionId,
                ),
            }}
            render={poster}
          />
        );
    }
  };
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
          openPerson={openPerson}
          ask={ask}
          discover={!identity.child}
        />
      ) : (
        <ScrollView ref={anchors.scroll} {...pageScroll} refreshControl={pullRefresh}>
          {launcher && pinnedApps.length > 0 && (
            <HomeShelf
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
          {content && (appsLoaded || !launcher) && (
            <>
              {content.requests && (
                <RequestStatus
                  summary={content.requests}
                  open={() => show("requests")}
                  anchor={anchors.row("requests")}
                />
              )}
              {content.rows.map(homeRow)}
              {content.empty ? (
                <EmptyCatalog title="Your library is empty">
                  {identity.admin && (
                    <Button icon="plus" title="Add a library" action={() => show("settings")} />
                  )}
                </EmptyCatalog>
              ) : (
                <View style={{ flexDirection: "row" }}>
                  <Button icon="settings" title="Edit Home" action={() => setArranging(true)} />
                </View>
              )}
            </>
          )}
        </ScrollView>
      )}
      {arranging && (
        <HomeEditor
          api={api}
          close={() => setArranging(false)}
          saved={() => setVersion((value) => value + 1)}
        />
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
