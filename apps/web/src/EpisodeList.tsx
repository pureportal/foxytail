import { useState } from "react";
import type { Item, TelevisionEpisode } from "@foxytail/contracts";
import { resolutionLabel } from "@foxytail/features";
import { useContextMenu } from "./ContextMenu";
import { Icon } from "./Icon";
import { DownloadButton } from "./offline/DownloadButton";
import "./episode-list.css";

type EpisodeActions = {
  loading: boolean;
  play: (item: Item) => void;
  playFrom: (episode: TelevisionEpisode) => void;
  onWatched: (episode: TelevisionEpisode) => void;
  onSegments?: (item: Item) => void;
};

export function EpisodeList({
  episodes,
  absolute,
  seasonSelected,
  ...actions
}: EpisodeActions & {
  episodes: TelevisionEpisode[];
  absolute: boolean;
  seasonSelected: boolean;
}) {
  return (
    <ol className="episode-list" aria-label="Episodes">
      {episodes.map((episode) => (
        <EpisodeRow
          key={episode.occurrenceId}
          episode={episode}
          absolute={absolute}
          seasonSelected={seasonSelected}
          {...actions}
        />
      ))}
    </ol>
  );
}

function versionName(item: Item, versions: Item[]) {
  if (item.resolution == null) return item.title;
  const shared = versions.filter((other) => other.resolution === item.resolution).length > 1;
  return shared
    ? `${resolutionLabel(item.resolution)} · ${item.title}`
    : resolutionLabel(item.resolution);
}

function EpisodeRow({
  episode,
  absolute,
  seasonSelected,
  loading,
  play,
  playFrom,
  onWatched,
  onSegments,
}: EpisodeActions & {
  episode: TelevisionEpisode;
  absolute: boolean;
  seasonSelected: boolean;
}) {
  const [version, setVersion] = useState("");
  const item =
    episode.versions.find((item) => item.id === version) ??
    episode.versions.find((item) => item.available !== false);
  const number = String(episode.displayNumber).padStart(2, "0");
  const title = episode.displayTitle ?? episode.title ?? `Episode ${episode.displayNumber}`;
  const season =
    absolute || episode.displaySeason == null
      ? null
      : episode.displaySeason === 0
        ? "Special"
        : `Season ${episode.displaySeason}`;
  const duration = Number(item?.metadata.duration ?? item?.duration);
  const minutes =
    Number.isFinite(duration) && duration > 0 ? Math.max(1, Math.round(duration / 60)) : null;
  const position = item?.position ?? 0;
  const resume = !episode.watched && position > 0;
  const available = episode.available && item !== undefined && item.available !== false;
  const playable = !loading && available;
  const start = () => {
    if (!item) return;
    if (version) play(item);
    else playFrom(episode);
  };
  const context = useContextMenu(`${title} actions`, () => [
    { label: resume ? "Resume" : "Play", icon: "play", disabled: !playable, onSelect: start },
    {
      label: episode.watched ? "Mark unwatched" : "Mark watched",
      icon: episode.watched ? "replay" : "check",
      disabled: loading || !episode.versions.length,
      onSelect: () => onWatched(episode),
    },
    ...(onSegments && item
      ? [
          {
            label: "Intro and credits",
            icon: "skipForward" as const,
            disabled: loading,
            onSelect: () => onSegments(item),
          },
        ]
      : []),
  ]);
  return (
    <li className={`episode-row${episode.watched ? " episode-row-watched" : ""}`}>
      <button
        className="episode-open"
        disabled={!playable}
        aria-label={`${resume ? "Resume" : "Play"} ${season ? `${season}, ` : ""}episode ${episode.displayNumber}${episode.title || episode.displayTitle ? `, ${title}` : ""}`}
        onClick={start}
        {...context.triggerProps}
      >
        <span className="episode-number" aria-hidden="true">
          {number}
        </span>
        <span className="episode-copy">
          <span className="episode-title">{title}</span>
          <span className="episode-meta">
            {season && !seasonSelected && <span>{season}</span>}
            {minutes && <span>{minutes} min</span>}
            {episode.airDate && <time dateTime={episode.airDate}>{episode.airDate}</time>}
            {!episode.available && <span>Unavailable</span>}
            {resume && <span>Resume</span>}
          </span>
          {resume && duration > 0 && (
            <progress
              className="episode-progress"
              value={Math.min(position, duration)}
              max={duration}
              aria-label="Watched progress"
            />
          )}
        </span>
        <span className="episode-play" aria-hidden="true">
          <Icon name="play" filled />
        </span>
      </button>
      <span className="episode-actions">
        {available && !item.protected && <DownloadButton items={[item.id]} title={title} compact />}
        <button
          className="episode-watched icon-button"
          aria-label={episode.watched ? "Mark unwatched" : "Mark watched"}
          aria-pressed={episode.watched}
          disabled={loading || !episode.versions.length}
          onClick={() => onWatched(episode)}
        >
          <Icon name="check" />
        </button>
      </span>
      {episode.versions.length > 1 && (
        <label className="episode-versions">
          Version
          <select
            value={item?.id ?? ""}
            disabled={loading}
            onChange={(event) => setVersion(event.target.value)}
          >
            {episode.versions.map((item) => (
              <option key={item.id} value={item.id} disabled={item.available === false}>
                {versionName(item, episode.versions)}
              </option>
            ))}
          </select>
        </label>
      )}
      {context.menu}
    </li>
  );
}
