import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import {
  homeRowLabels,
  itemTitle,
  seriesEpisode,
  titleTargetLabels,
  type TitleTarget,
} from "@foxytail/features";
import { ArtworkImage } from "./ArtworkImage";
import type { MenuAction } from "./ContextMenu";
import { Icon } from "./Icon";
import { PlayCard } from "./PlayCard";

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
  items,
  leading,
  onPlay,
  onOpen,
  onDismiss,
}: {
  api: Api;
  items: Item[];
  leading: boolean;
  onPlay: (item: Item) => void;
  onOpen: (target: TitleTarget) => void;
  onDismiss: (item: Item) => void;
}) {
  const actions = (item: Item): MenuAction[] => {
    const target = itemTitle(item);
    return [
      ...(target
        ? [
            {
              label: titleTargetLabels[target.type],
              icon: "info" as const,
              onSelect: () => onOpen(target),
            },
          ]
        : []),
      "separator",
      {
        label: "Remove from Continue watching",
        icon: "close",
        onSelect: () => onDismiss(item),
      },
    ];
  };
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
              actions={actions(item)}
              onDismiss={{
                label: `Remove ${seriesEpisode(item).series ?? item.title} from Continue watching`,
                dismiss: () => onDismiss(item),
              }}
            />
          ))}
        </ul>
      </section>
    </>
  );
}
