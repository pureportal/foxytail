import { useEffect, useMemo, useState } from "react";
import { get_request, type Api } from "@foxytail/sdk";
import type { components } from "@foxytail/contracts";

type Episode = components["schemas"]["EpisodeProgress"];

const PAGE_SIZE = 50;

function released(episode: Episode) {
  return !episode.airDate || new Date(episode.airDate).getTime() <= Date.now();
}

function state(episode: Episode) {
  if (episode.available) return "Available";
  if (released(episode)) return "Missing";
  return `Airs ${new Date(episode.airDate!).toLocaleDateString()}`;
}

function SeasonEpisodes({
  season,
  episodes,
  open,
}: {
  season: number;
  episodes: Episode[];
  open: boolean;
}) {
  const [page, setPage] = useState(0);
  const available = episodes.filter((episode) => episode.available).length;
  return (
    <details className="request-season" open={open}>
      <summary>
        <span>{season === 0 ? (open ? "Episodes" : "Specials") : `Season ${season}`}</span>
        <span className="request-season-count">
          {available} of {episodes.length}
        </span>
        <meter min={0} max={episodes.length} value={available} aria-hidden="true" />
      </summary>
      <ul>
        {episodes.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((episode) => (
          <li key={episode.episode} data-available={episode.available || undefined}>
            <span className="request-episode-number">{episode.episode}</span>
            <span className="request-episode-title">
              {episode.title ?? `Episode ${episode.episode}`}
            </span>
            <span className="request-episode-state">{state(episode)}</span>
          </li>
        ))}
      </ul>
      {episodes.length > PAGE_SIZE && (
        <nav aria-label="Episode pages">
          <button type="button" disabled={page === 0} onClick={() => setPage((value) => value - 1)}>
            Previous episodes
          </button>
          <button
            type="button"
            disabled={(page + 1) * PAGE_SIZE >= episodes.length}
            onClick={() => setPage((value) => value + 1)}
          >
            Next episodes
          </button>
        </nav>
      )}
    </details>
  );
}

export function RequestEpisodes({
  api,
  id,
  run,
}: {
  api: Api;
  id: string;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [episodes, setEpisodes] = useState<Episode[]>([]);
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    let active = true;
    setLoading(true);
    void run(async () => {
      try {
        const detail = await get_request(api, { id });
        if (active) setEpisodes(detail.episodes);
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
    };
  }, [api, id, run, attempt]);
  const seasons = useMemo(() => {
    const groups = new Map<number, Episode[]>();
    for (const episode of episodes) {
      groups.set(episode.season, [...(groups.get(episode.season) ?? []), episode]);
    }
    return [...groups.entries()].sort(([a], [b]) => a - b);
  }, [episodes]);
  return (
    <section aria-label="Requested episodes" className="request-episodes">
      {loading && !seasons.length ? (
        <p role="status">Loading episodes…</p>
      ) : (
        seasons.map(([season, list]) => (
          <SeasonEpisodes
            key={season}
            season={season}
            episodes={list}
            open={seasons.length === 1}
          />
        ))
      )}
      {(!loading || seasons.length > 0) && (
        <button disabled={loading} onClick={() => setAttempt((value) => value + 1)}>
          Refresh episodes
        </button>
      )}
    </section>
  );
}
