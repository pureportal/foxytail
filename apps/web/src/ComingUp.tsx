import { useCallback, useEffect, useState } from "react";
import type { Api } from "@foxytail/sdk";
import {
  loadComingUp,
  message,
  setSeriesFollowed,
  upcomingDays,
  upcomingEpisodeLabel,
  type ComingUp as Content,
  type TitleTarget,
} from "@foxytail/features";
import type { FollowedSeries } from "@foxytail/contracts";
import { DiscoverImageView } from "./DiscoverPoster";
import { Icon } from "./Icon";
import { SectionSpinner } from "./Spinner";
import "./coming-up.css";

function Poster({ api, file }: { api: Api; file: string | null | undefined }) {
  return (
    <span className="coming-up-poster" aria-hidden="true">
      <Icon name="series" />
      <DiscoverImageView api={api} file={file} size="w185" className="coming-up-poster-image" />
    </span>
  );
}

export function ComingUp({
  api,
  run,
  openTitle,
  discover,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  openTitle: (target: TitleTarget) => void;
  discover: () => void;
}) {
  const [content, setContent] = useState<Content | null>(null);
  const [unfollowing, setUnfollowing] = useState<string | null>(null);
  const load = useCallback(async () => setContent(await loadComingUp(api)), [api]);
  useEffect(() => {
    void run(load);
  }, [load, run]);
  const unfollow = (series: FollowedSeries) => {
    setUnfollowing(series.tmdbId);
    void run(async () => {
      await setSeriesFollowed(api, series.tmdbId, false);
      await load();
    }).finally(() => setUnfollowing(null));
  };
  const open = (series: string | null | undefined) =>
    series ? () => openTitle({ type: "series", id: series }) : undefined;
  return (
    <section className="coming-up-page" aria-labelledby="coming-up-title">
      <div className="page-heading">
        <h1 id="coming-up-title">Coming up</h1>
      </div>
      {content === null && <SectionSpinner label="Loading" />}
      {content?.followed.length === 0 && (
        <div className="empty-state">
          <Icon name="calendar" />
          <h2>You don’t follow any series</h2>
          <button type="button" className="primary button-with-icon" onClick={discover}>
            <Icon name="discover" />
            Find series
          </button>
        </div>
      )}
      {content && content.followed.length > 0 && (
        <>
          {content.upcoming.length === 0 && (
            <p className="coming-up-none">No new episodes announced.</p>
          )}
          {upcomingDays(content.upcoming).map((day) => (
            <section key={day.date} aria-labelledby={`day-${day.date}`}>
              <h2 id={`day-${day.date}`}>{day.label}</h2>
              <ul className="coming-up-list">
                {day.episodes.map((episode) => (
                  <li key={episode.id}>
                    <button
                      type="button"
                      className="coming-up-entry"
                      disabled={!episode.seriesId}
                      onClick={open(episode.seriesId)}
                    >
                      <Poster api={api} file={episode.poster} />
                      <span className="coming-up-copy">
                        <strong>{episode.title}</strong>
                        <span>{upcomingEpisodeLabel(episode)}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section aria-labelledby="following-title">
            <h2 id="following-title">Following</h2>
            <ul className="coming-up-list">
              {content.followed.map((series) => (
                <li key={series.tmdbId}>
                  <button
                    type="button"
                    className="coming-up-entry"
                    disabled={!series.seriesId}
                    onClick={open(series.seriesId)}
                  >
                    <Poster api={api} file={series.poster} />
                    <span className="coming-up-copy">
                      <strong>{series.title}</strong>
                      {series.error && (
                        <span className="coming-up-problem">{message(series.error)}</span>
                      )}
                    </span>
                  </button>
                  <button
                    type="button"
                    aria-label={`Unfollow ${series.title}`}
                    disabled={unfollowing !== null}
                    onClick={() => unfollow(series)}
                  >
                    Unfollow
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </section>
  );
}
