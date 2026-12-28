import { useCallback, useEffect, useRef, useState } from "react";
import type { Api } from "@foxytail/sdk";
import { dismiss_continue_watching } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import {
  cachedContinueWatching,
  homeRowLabels,
  loadContinueWatching,
  seriesEpisode,
} from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import { Icon } from "./Icon";
import { PlayCard } from "./PlayCard";

const refreshDelay = 150;

function started(item: Item) {
  return (item.position ?? 0) > 0;
}

function FeaturedTitle({ api, item, onPlay }: { api: Api; item: Item; onPlay: () => void }) {
  const { series, episode } = seriesEpisode(item);
  const overview = typeof item.metadata.overview === "string" ? item.metadata.overview : "";
  return (
    <section className="library-feature" aria-label={series ?? item.title}>
      <div className="library-feature-backdrop" aria-hidden="true">
        <ArtworkImage api={api} artwork={item.artwork!} variant="backdrop" />
      </div>
      <div className="library-feature-copy">
        <h2>{series ?? item.title}</h2>
        {series && episode !== item.title && <p className="library-feature-subtitle">{episode}</p>}
        {overview && <p className="library-feature-overview">{overview}</p>}
        <div className="library-feature-actions">
          <button className="primary button-with-icon" onClick={onPlay}>
            <Icon name="play" filled />
            {started(item) ? "Resume" : "Play next"}
          </button>
          {started(item) && (
            <progress
              aria-label={`${item.title} playback progress`}
              value={item.position ?? 0}
              max={item.duration || 1}
            />
          )}
        </div>
      </div>
    </section>
  );
}

export function ContinueWatching({
  api,
  version,
  leading,
  onPlay,
  onError,
}: {
  api: Api;
  version: unknown;
  leading: boolean;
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
      await dismiss_continue_watching(api, { id: item.id });
    } catch (error) {
      setItems(previous);
      onError(error);
      return;
    }
    await reload();
  }
  if (items.length === 0) return null;
  const featured = leading ? items.find((item) => item.artwork?.backdropFingerprint) : undefined;
  return (
    <>
      {featured && <FeaturedTitle api={api} item={featured} onPlay={() => onPlay(featured)} />}
      <section className="continue-watching" aria-labelledby="continue-watching-title">
        <h2 id="continue-watching-title">{homeRowLabels.continue_watching}</h2>
        <ul>
          {items.map((item) => (
            <PlayCard
              key={item.id}
              api={api}
              item={item}
              playLabel={started(item) ? "Resume" : "Play next"}
              episodePrefix={started(item) ? "" : "Next: "}
              onPlay={() => onPlay(item)}
              actions={[
                {
                  label: "Remove from Continue watching",
                  icon: "close",
                  onSelect: () => void dismiss(item),
                },
              ]}
              onDismiss={{
                label: `Remove ${seriesEpisode(item).series ?? item.title} from Continue watching`,
                dismiss: () => void dismiss(item),
              }}
            />
          ))}
        </ul>
      </section>
    </>
  );
}
