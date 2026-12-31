import { useEffect, useState } from "react";
import {
  add_favorite,
  mark_watched,
  remove_favorite,
  dismiss_continue_watching,
  save_watchlist_entry,
  type Api,
} from "@foxytail/sdk";
import type { HomeRow, Identity, Item, WatchlistTarget } from "@foxytail/contracts";
import {
  cachedHome,
  homeRowKey,
  homeRowLabel,
  itemPosterIcon,
  itemTitle,
  loadHome,
  readingPercent,
  requestGroupLabels,
  setTitleFavorite,
  setTitleWatched,
  withoutContinueWatching,
  type HomeContent,
  type HomeRowContent,
  type StatefulTitle,
  type TitleTarget,
  type VideoQueueStart,
} from "@foxytail/features";
import { bookActions, movieActions, seriesActions, stateActions } from "./catalogActions";
import { AskComposer } from "./recommendations/AskComposer";
import type { MenuAction } from "./ContextMenu";
import { MediaPoster } from "./MediaPoster";
import { notify } from "./Toasts";
import { ContinueWatching } from "./ContinueWatching";
import { HomeEditor } from "./HomeEditor";
import { HomeShelf } from "./HomeShelf";
import { PlayCard } from "./PlayCard";
import { Icon, type IconName } from "./Icon";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { ReadingShelf } from "./books/ReadingShelf";
import "./books/books.css";
import type { Screen } from "./routes";
import "./home.css";

type ShelfRow = Exclude<HomeRow["kind"], "continue_watching" | "reading" | "new_episodes">;

const shelfScreens: Record<ShelfRow, Screen> = {
  movies: "Movies",
  series: "Series",
  music: "Music",
  books: "Books",
  watchlist: "Collections",
  collection: "Collections",
};

function shelfMeta(item: Item) {
  const year = typeof item.metadata.year === "number" ? item.metadata.year : null;
  const genre = Array.isArray(item.metadata.genres)
    ? item.metadata.genres.find((value) => typeof value === "string")
    : null;
  return [year, genre].filter(Boolean).join(" · ");
}

function StatusTile({
  icon,
  count,
  label,
  tone,
  onOpen,
}: {
  icon: IconName;
  count: number;
  label: string;
  tone?: "attention";
  onOpen: () => void;
}) {
  if (count === 0) return null;
  return (
    <li>
      <button type="button" className="home-status-tile" data-tone={tone} onClick={onOpen}>
        <span className="home-status-icon" aria-hidden="true">
          <Icon name={icon} />
        </span>
        <strong>{count}</strong>
        <span>{label}</span>
        <Icon name="chevronRight" />
      </button>
    </li>
  );
}

export function Home({
  api,
  identity,
  run,
  version,
  playItem,
  playSeries,
  openTitle,
  show,
  onEdit,
  assistant,
  voice,
  ask,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  version: number;
  playItem: (item: Item) => void;
  playSeries: (series: string, from?: VideoQueueStart) => void;
  openTitle: (target: TitleTarget) => void;
  show: (screen: Screen, detail?: string | null) => void;
  onEdit: (item: Item) => void;
  assistant: boolean;
  voice: boolean;
  ask: (question: string, spoken: boolean) => void;
}) {
  const [content, setContent] = useState<HomeContent | null>(() =>
    cachedHome(api, { requests: !identity.child }),
  );
  const [reload, setReload] = useState(0);
  const [arranging, setArranging] = useState(false);
  useEffect(() => {
    let current = true;
    void run(async () => {
      const next = await loadHome(api, { requests: !identity.child });
      if (current) setContent(next);
    });
    return () => {
      current = false;
    };
  }, [api, run, identity.child, version, reload]);
  const requests = content?.requests;
  const changed = async () => setReload((value) => value + 1);
  const itemActions = (item: Item, target: TitleTarget | null): MenuAction[] => {
    const common = { admin: identity.admin, run, editMetadata: () => onEdit(item) };
    const watchlist = (target: WatchlistTarget) => ({
      watchlisted: item.watchlisted === true,
      setWatchlisted: async (saved: boolean) => {
        await save_watchlist_entry(api, { target, saved });
        notify(saved ? "Added to watchlist" : "Removed from watchlist");
        await changed();
      },
    });
    const state = (title: StatefulTitle, known: boolean) => ({
      favorite: item.favorite === true,
      watched: known ? item.watched === true : null,
      started: known && Boolean(item.position),
      setFavorite: async (favorite: boolean) => {
        await setTitleFavorite(api, title, favorite);
        await changed();
      },
      setWatched: async (watched: boolean) => {
        await setTitleWatched(api, title, watched);
        await changed();
      },
    });
    const open = () => target && openTitle(target);
    switch (target?.type) {
      case "movie":
        return movieActions({
          ...common,
          available: item.available !== false,
          state: state({ type: "movie", id: target.id }, true),
          watchlist: watchlist({ type: target.type, id: target.id }),
          play: () => playItem(item),
          open,
        });
      case "series":
        return seriesActions({
          ...common,
          available: item.available !== false,
          state: state({ type: "series", id: target.id }, false),
          watchlist: watchlist({ type: target.type, id: target.id }),
          playNext: () => playSeries(target.id),
          shuffle: () => playSeries(target.id, { shuffle: true }),
          open,
        });
      case "book":
        return bookActions({
          ...common,
          state: state({ type: "book", id: target.id }, false),
          open,
        });
      default:
        return [
          {
            label: item.position && !item.watched ? "Resume" : "Play",
            icon: "play",
            disabled: item.available === false,
            onSelect: () => playItem(item),
          },
          ...stateActions("movie", run, {
            favorite: item.favorite === true,
            watched: item.watched === true,
            started: Boolean(item.position),
            setFavorite: async (favorite) => {
              if (favorite) await add_favorite(api, { id: item.id });
              else await remove_favorite(api, { id: item.id });
              await changed();
            },
            setWatched: async (watched) => {
              await mark_watched(api, { id: item.id }, { watched });
              await changed();
            },
          }),
        ];
    }
  };
  const pendingRequests = requests
    ? requests.active + requests.attention + requests.approval > 0
    : false;
  const poster = (item: Item) => {
    const target = itemTitle(item);
    const meta = shelfMeta(item);
    const unavailable = target?.type !== "release" && item.available === false;
    return (
      <MediaPoster
        key={item.id}
        api={api}
        id={item.id}
        title={item.parentTitle ?? item.title}
        artwork={item.artwork}
        icon={itemPosterIcon(item)}
        square={item.kind === "music"}
        watched={target?.type === "movie" && item.watched === true}
        progress={
          target?.type === "movie" && item.duration
            ? (item.position ?? 0) / item.duration
            : undefined
        }
        unavailable={unavailable}
        disabled={false}
        onOpen={() => (target ? openTitle(target) : playItem(item))}
        actions={target?.type === "release" ? undefined : () => itemActions(item, target)}
      >
        {meta && <span>{meta}</span>}
        {unavailable && <span>Not on disk</span>}
      </MediaPoster>
    );
  };
  const playEpisode = (item: Item) =>
    item.seriesId && item.episodeId
      ? playSeries(item.seriesId, { startEpisodeId: item.episodeId })
      : playItem(item);
  const dismiss = (item: Item) =>
    void run(async () => {
      setContent((current) => current && withoutContinueWatching(current, item.id));
      try {
        await dismiss_continue_watching(api, { id: item.id });
      } finally {
        await changed();
      }
    });
  const homeRow = ({ row, items, books }: HomeRowContent, index: number) => {
    const key = homeRowKey(row);
    switch (row.kind) {
      case "continue_watching":
        return (
          <ContinueWatching
            key={key}
            api={api}
            items={items}
            leading={index === 0}
            onPlay={(item) => (item.seriesId ? playSeries(item.seriesId) : playItem(item))}
            onOpen={openTitle}
            onDismiss={dismiss}
          />
        );
      case "reading":
        return (
          <ReadingShelf
            key={key}
            api={api}
            books={books}
            onOpen={(id) => openTitle({ type: "book", id })}
            actions={(book) =>
              bookActions({
                admin: false,
                run,
                open: () => openTitle({ type: "book", id: book.id }),
                state: {
                  favorite: book.favorite,
                  watched: readingPercent(book.progress) === 100,
                  started: true,
                  setFavorite: async (favorite) => {
                    await setTitleFavorite(api, { type: "book", id: book.id }, favorite);
                    await changed();
                  },
                  setWatched: async (finished) => {
                    await setTitleWatched(api, { type: "book", id: book.id }, finished);
                    await changed();
                  },
                },
              })
            }
          />
        );
      case "new_episodes":
        return (
          <section key={key} className="continue-watching" aria-labelledby="new-episodes-title">
            <h2 id="new-episodes-title">{homeRowLabel(row)}</h2>
            <ul>
              {items.map((item) => (
                <PlayCard
                  key={item.id}
                  api={api}
                  item={item}
                  playLabel="Play"
                  onPlay={() => playEpisode(item)}
                  actions={
                    item.seriesId
                      ? [
                          {
                            label: "Open series",
                            icon: "series",
                            onSelect: () => openTitle({ type: "series", id: item.seriesId! }),
                          },
                        ]
                      : []
                  }
                />
              ))}
            </ul>
          </section>
        );
      default: {
        const screen = shelfScreens[row.kind];
        const detail = row.kind === "watchlist" ? row.kind : row.collectionId;
        return (
          <HomeShelf
            key={key}
            id={key}
            title={homeRowLabel(row)}
            onAll={() => show(screen, detail)}
          >
            {items.map(poster)}
          </HomeShelf>
        );
      }
    }
  };
  return (
    <div className="home">
      <h1 className="sr-only">Home</h1>
      {content && (assistant || pendingRequests) && (
        <div className="home-bar">
          {assistant && (
            <div className="home-ask">
              <AskComposer
                api={api}
                label="Ask AI what to watch"
                placeholder="Ask AI what to watch"
                disabled={false}
                voice={voice}
                onAsk={ask}
              />
            </div>
          )}
          {requests && pendingRequests && (
            <ul className="home-status" aria-label="Requests">
              <StatusTile
                icon="warning"
                tone="attention"
                count={requests.attention}
                label={requestGroupLabels.attention}
                onOpen={() => show("Requests")}
              />
              <StatusTile
                icon="review"
                count={requests.approval}
                label={requestGroupLabels.approval}
                onOpen={() => show("Requests")}
              />
              <StatusTile
                icon="download"
                count={requests.active}
                label={requestGroupLabels.active}
                onOpen={() => show("Requests")}
              />
            </ul>
          )}
        </div>
      )}
      {content === null ? <MediaGridSkeleton count={8} /> : content.rows.map(homeRow)}
      {content?.empty && (
        <div className="empty-state">
          <h2>Your library is empty</h2>
          {identity.admin ? (
            <button
              className="primary button-with-icon"
              onClick={() => show("Settings", "libraries")}
            >
              <Icon name="plus" />
              Add a library
            </button>
          ) : (
            <p>Ask an administrator for library access.</p>
          )}
        </div>
      )}
      {content && !content.empty && (
        <button
          type="button"
          className="home-edit button-with-icon"
          onClick={() => setArranging(true)}
        >
          <Icon name="settings" />
          Edit Home
        </button>
      )}
      {arranging && (
        <HomeEditor
          api={api}
          onClose={() => setArranging(false)}
          onSaved={() => setReload((value) => value + 1)}
        />
      )}
    </div>
  );
}
