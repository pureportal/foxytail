import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { catalog_dismiss_continue_watching } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { cachedContinueWatching, loadContinueWatching } from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import { Icon } from "./Icon";
import { useContextMenu } from "./ContextMenu";
import "./continue-watching.css";

const refreshDelay = 150;

function ContinueWatchingCard({
  api,
  item,
  onPlay,
  onDismiss,
}: {
  api: Api;
  item: Item;
  onPlay: () => void;
  onDismiss: () => void;
}) {
  const series = typeof item.metadata.series_title === "string" ? item.metadata.series_title : null;
  const started = (item.position ?? 0) > 0;
  const episode =
    series && item.title.startsWith(`${series} — `)
      ? item.title.slice(series.length + 3)
      : item.title;
  const context = useContextMenu(`${series ?? item.title} actions`, () => [
    { label: started ? "Resume" : "Play next", icon: "play", onSelect: onPlay },
    { label: "Remove from Continue watching", icon: "close", onSelect: onDismiss },
  ]);
  return (
    <li>
      <button
        aria-label={`${started ? "Resume" : "Play next"} ${series ? `${series}, ` : ""}${item.title}`}
        onClick={onPlay}
        {...context.triggerProps}
      >
        <span className="continue-watching-art">
          <span className="continue-watching-missing" aria-hidden="true">
            <Icon name={series ? "series" : "movies"} />
          </span>
          {item.artwork && (
            <ArtworkImage
              api={api}
              artwork={item.artwork}
              variant={item.artwork.backdrop_fingerprint ? "backdrop" : "poster"}
            />
          )}
          <span className="continue-watching-play" aria-hidden="true">
            <Icon name="play" filled />
          </span>
          {started && (
            <span
              className="continue-watching-progress"
              style={{
                width: `${Math.min(100, ((item.position ?? 0) / (item.duration || 1)) * 100)}%`,
              }}
            />
          )}
        </span>
        <span className="continue-watching-title">{series ?? item.title}</span>
        {series && (
          <span className="continue-watching-subtitle">
            {started ? episode : `Next: ${episode}`}
          </span>
        )}
      </button>
      <button
        className="continue-watching-dismiss"
        aria-label={`Remove ${series ?? item.title} from Continue watching`}
        title="Remove"
        onClick={onDismiss}
      >
        <Icon name="close" />
      </button>
      {context.menu}
    </li>
  );
}

export function ContinueWatching({
  api,
  version,
  onPlay,
  onError,
}: {
  api: Api;
  version: unknown;
  onPlay: (item: Item) => void;
  onError: (error: unknown) => void;
}) {
  const [items, setItems] = useState<Item[]>(() => cachedContinueWatching(api));
  const generation = useRef(0);
  const reload = useCallback(() => {
    const requested = ++generation.current;
    return loadContinueWatching(api).then(
      (result) => {
        if (requested === generation.current) setItems(result);
      },
      (error) => {
        if (requested === generation.current) onError(error);
      },
    );
  }, [api, onError]);
  useEffect(() => {
    const timer = setTimeout(() => void reload(), refreshDelay);
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [reload, version]);
  async function dismiss(item: Item) {
    const previous = items;
    generation.current++;
    setItems(items.filter((entry) => entry.id !== item.id));
    try {
      await catalog_dismiss_continue_watching(api, { id: item.id });
    } catch (error) {
      setItems(previous);
      onError(error);
      return;
    }
    await reload();
  }
  if (items.length === 0) return null;
  const featured = items.find((item) => item.artwork?.backdrop_fingerprint);
  const featuredSeries =
    featured && typeof featured.metadata.series_title === "string"
      ? featured.metadata.series_title
      : null;
  const featuredOverview =
    featured && typeof featured.metadata.overview === "string" ? featured.metadata.overview : "";
  const featuredStarted = (featured?.position ?? 0) > 0;
  return (
    <>
      {featured && (
        <section className="library-feature" aria-label={featuredSeries ?? featured.title}>
          <div className="library-feature-backdrop" aria-hidden="true">
            <ArtworkImage api={api} artwork={featured.artwork!} variant="backdrop" />
          </div>
          <div className="library-feature-copy">
            <h2>{featuredSeries ?? featured.title}</h2>
            {featuredSeries && featured.title.startsWith(`${featuredSeries} — `) && (
              <p className="library-feature-subtitle">
                {featured.title.slice(featuredSeries.length + 3)}
              </p>
            )}
            {featuredOverview && <p className="library-feature-overview">{featuredOverview}</p>}
            <div className="library-feature-actions">
              <button className="primary button-with-icon" onClick={() => onPlay(featured)}>
                <Icon name="play" filled />
                {featuredStarted ? "Resume" : "Play next"}
              </button>
              {featuredStarted && (
                <progress
                  aria-label={`${featured.title} playback progress`}
                  value={featured.position ?? 0}
                  max={featured.duration || 1}
                />
              )}
            </div>
          </div>
        </section>
      )}
      <section className="continue-watching" aria-labelledby="continue-watching-title">
        <h2 id="continue-watching-title">Continue watching</h2>
        <ul>
          {items.map((item) => (
            <ContinueWatchingCard
              key={item.id}
              api={api}
              item={item}
              onPlay={() => onPlay(item)}
              onDismiss={() => void dismiss(item)}
            />
          ))}
        </ul>
      </section>
    </>
  );
}
