import { useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import type { Identity, Item } from "@foxytail/contracts";
import {
  loadHome,
  requestGroupLabels,
  type HomeContent,
  type HomeShelf,
  type TitleTarget,
} from "@foxytail/features";
import { CatalogCard } from "./CatalogCard";
import { ContinueWatching } from "./ContinueWatching";
import { Icon, type IconName } from "./Icon";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { ReadingShelf } from "./books/ReadingShelf";
import "./books/books.css";
import type { Screen } from "./routes";
import "./home.css";

const shelves: Record<HomeShelf["section"], { title: string; screen: Screen }> = {
  movies: { title: "Recently added movies", screen: "Movies" },
  series: { title: "Recently added series", screen: "Series" },
  music: { title: "Recently added music", screen: "Music" },
  books: { title: "Recently added books", screen: "Books" },
};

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
  onError,
}: {
  api: Api;
  identity: Identity;
  run: (work: () => Promise<void>) => Promise<void>;
  version: number;
  playItem: (item: Item) => void;
  playSeries: (series: string) => void;
  openTitle: (target: TitleTarget) => void;
  show: (screen: Screen, detail?: string | null) => void;
  onEdit: (item: Item) => void;
  onError: (error: unknown) => void;
}) {
  const [content, setContent] = useState<HomeContent | null>(null);
  const [reload, setReload] = useState(0);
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
  const empty = content !== null && content.shelves.length === 0 && content.reading.length === 0;
  return (
    <div className="home">
      <div className="page-heading">
        <h1>Home</h1>
      </div>
      {requests && requests.active + requests.attention + requests.approval > 0 && (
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
      <ContinueWatching
        api={api}
        version={version}
        onPlay={(item) => (item.series_id ? playSeries(item.series_id) : playItem(item))}
        onError={onError}
      />
      {content && content.reading.length > 0 && (
        <ReadingShelf
          api={api}
          books={content.reading}
          onOpen={(id) => openTitle({ type: "book", id })}
        />
      )}
      {content === null && <MediaGridSkeleton count={8} />}
      {content?.shelves.map((shelf) => (
        <section
          key={shelf.section}
          className="home-shelf"
          aria-labelledby={`shelf-${shelf.section}`}
        >
          <div className="section-heading">
            <h2 id={`shelf-${shelf.section}`}>{shelves[shelf.section].title}</h2>
            <button
              type="button"
              className="home-shelf-more button-with-icon"
              aria-label={`See all ${shelves[shelf.section].screen.toLowerCase()}`}
              onClick={() => show(shelves[shelf.section].screen)}
            >
              See all
              <Icon name="chevronRight" />
            </button>
          </div>
          <div className="grid catalog-grid home-shelf-items">
            {shelf.items.map((item) => (
              <CatalogCard
                key={item.id}
                api={api}
                item={item}
                admin={identity.admin}
                grouped
                onPlay={() => playItem(item)}
                onOpen={openTitle}
                onEdit={() => onEdit(item)}
                onChanged={async () => setReload((value) => value + 1)}
                run={run}
                manage={(page) => show("Settings", page)}
              />
            ))}
          </div>
        </section>
      ))}
      {empty && (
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
    </div>
  );
}
