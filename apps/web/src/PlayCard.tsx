import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { seriesEpisode } from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import { useContextMenu, type MenuAction } from "./ContextMenu";
import { Icon } from "./Icon";
import "./continue-watching.css";

export function PlayCard({
  api,
  item,
  playLabel,
  episodePrefix = "",
  onPlay,
  actions = [],
  onDismiss,
}: {
  api: Api;
  item: Item;
  playLabel: string;
  episodePrefix?: string;
  onPlay: () => void;
  actions?: MenuAction[];
  onDismiss?: { label: string; dismiss: () => void };
}) {
  const { series, episode } = seriesEpisode(item);
  const title = series ?? item.title;
  const progress = Math.min(1, (item.position ?? 0) / (item.duration || 1));
  const context = useContextMenu(`${title} actions`, () => [
    { label: playLabel, icon: "play", onSelect: onPlay },
    ...actions,
  ]);
  return (
    <li>
      <button
        aria-label={`${playLabel} ${series ? `${series}, ` : ""}${item.title}`}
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
              variant={item.artwork.backdropFingerprint ? "backdrop" : "poster"}
            />
          )}
          <span className="continue-watching-play" aria-hidden="true">
            <Icon name="play" filled />
          </span>
          {progress > 0 && (
            <span className="continue-watching-progress" style={{ width: `${progress * 100}%` }} />
          )}
        </span>
        <span className="continue-watching-title">{title}</span>
        {series && (
          <span className="continue-watching-subtitle">{`${episodePrefix}${episode}`}</span>
        )}
      </button>
      {onDismiss && (
        <button
          className="continue-watching-dismiss"
          aria-label={onDismiss.label}
          title="Remove"
          onClick={onDismiss.dismiss}
        >
          <Icon name="close" />
        </button>
      )}
      {context.menu}
    </li>
  );
}
