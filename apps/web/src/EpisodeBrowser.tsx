import { useId } from "react";
import type {
  Item,
  TelevisionSeriesDetail,
  TelevisionEpisode,
  TelevisionOrder,
} from "@foxytail/contracts";
import { seasonLabels } from "@foxytail/features";
import { EpisodeList } from "./EpisodeList";
import { DownloadButton } from "./offline/DownloadButton";
import { InfiniteScroll } from "./InfiniteScroll";
import { Spinner } from "./Spinner";
import { StableLabel } from "./StableLabel";
import "./episode-browser.css";

export function EpisodeBrowser({
  detail,
  episodes,
  orders,
  order,
  season,
  loading,
  cursor,
  filter,
  loadMore,
  play,
  playFrom,
  onWatched,
  onSegments,
  onSeasonWatched,
}: {
  detail: TelevisionSeriesDetail;
  episodes: TelevisionEpisode[];
  orders: TelevisionOrder[];
  order: string;
  season: number | null;
  loading: boolean;
  cursor: string | null;
  filter: (order: string, season: number | null) => void;
  loadMore: () => void;
  play: (item: Item) => void;
  playFrom: (episode: TelevisionEpisode) => void;
  onWatched: (episode: TelevisionEpisode) => void;
  onSegments?: (item: Item) => void;
  onSeasonWatched: (season: number, watched: boolean) => void;
}) {
  const id = useId();
  const seasons = [...detail.seasons].sort((a, b) => a.number - b.number);
  const selected =
    order === "absolute" ? undefined : seasons.find((entry) => entry.number === season);
  const selectedLabels = selected && seasonLabels(selected);
  const seasonItems =
    season === null
      ? []
      : episodes.flatMap((episode) => {
          const item = episode.available
            ? episode.versions.find((version) => version.available !== false)
            : undefined;
          return item && !item.protected ? [item.id] : [];
        });
  return (
    <section className="episode-browser" aria-labelledby={`${id}-heading`} aria-busy={loading}>
      <div className="episode-browser-heading">
        <h2 id={`${id}-heading`}>Episodes</h2>
        <div className="episode-browser-tools">
          {selectedLabels && seasonItems.length > 1 && (
            <DownloadButton
              items={seasonItems}
              title={selectedLabels.name}
              label={selectedLabels.download}
            />
          )}
          {selected && selectedLabels && episodes.some((episode) => episode.versions.length) && (
            <button
              disabled={loading}
              onClick={() => onSeasonWatched(selected.number, !selected.watched)}
            >
              <StableLabel
                value={selectedLabels.watched}
                options={[true, false].map(
                  (watched) => seasonLabels({ number: selected.number, watched }).watched,
                )}
              />
            </button>
          )}
          <label className="episode-order">
            Order
            <select
              value={order}
              disabled={loading}
              onChange={(event) => filter(event.target.value, null)}
            >
              <option value="aired">By season</option>
              <option value="absolute">Absolute</option>
              {orders.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>
      {order !== "absolute" && seasons.length > 0 && (
        <div className="season-picker" role="group" aria-label="Season">
          {seasons.map((entry) => (
            <button
              key={entry.id}
              aria-pressed={season === entry.number}
              disabled={loading}
              onClick={() => filter(order, entry.number)}
            >
              {entry.number === 0 ? "Specials" : `Season ${entry.number}`}
            </button>
          ))}
          <button
            aria-pressed={season === null}
            disabled={loading}
            onClick={() => filter(order, null)}
          >
            All seasons
          </button>
        </div>
      )}
      {loading && episodes.length === 0 && (
        <div className="episode-loading" role="status">
          <Spinner /> Loading episodes…
        </div>
      )}
      <EpisodeList
        episodes={episodes}
        absolute={order === "absolute"}
        seasonSelected={season !== null}
        loading={loading}
        play={play}
        playFrom={playFrom}
        onWatched={onWatched}
        onSegments={onSegments}
      />
      {!loading && episodes.length === 0 && (
        <p className="episode-empty">No episodes in this selection.</p>
      )}
      {cursor && (
        <InfiniteScroll
          cursor={cursor}
          loading={loading}
          label="Loading more episodes"
          onMore={loadMore}
        />
      )}
    </section>
  );
}
