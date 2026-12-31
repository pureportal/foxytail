import { useEffect, useState } from "react";
import { find_youtube_videos, type Api } from "@foxytail/sdk";
import type { YoutubeSearchResults, YoutubeVideo } from "@foxytail/contracts";
import { Icon } from "../Icon";
import { Spinner } from "../Spinner";
import {
  ChannelCard,
  PlaylistCard,
  Shelf,
  VideoGrid,
  YoutubeSkeleton,
  type OpenView,
} from "./YoutubeCards";

export function YoutubeResults({
  api,
  query,
  open,
  run,
}: {
  api: Api;
  query: string;
  open: OpenView;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [results, setResults] = useState<YoutubeSearchResults | null>(null);
  const [added, setAdded] = useState<YoutubeVideo[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setResults(null);
    setAdded([]);
    void run(async () => setResults(await find_youtube_videos(api, { q: query })));
  }, [api, run, query]);
  const more = (page: string) =>
    run(async () => {
      setLoading(true);
      try {
        const found = await find_youtube_videos(api, { q: query, cursor: page });
        setAdded((current) => [...current, ...found.videos]);
        setResults((current) => current && { ...current, nextCursor: found.nextCursor });
      } finally {
        setLoading(false);
      }
    });
  if (!results) return <YoutubeSkeleton />;
  if (!results.channels.length && !results.playlists.length && !results.videos.length)
    return (
      <div className="empty-state">
        <Icon name="search" />
        <h2>No results for “{query}”</h2>
      </div>
    );
  return (
    <div className="yt-home">
      {results.channels.length > 0 && (
        <Shelf title="Channels">
          <ul className="yt-channels yt-channels-row" aria-label="Channels">
            {results.channels.map((channel) => (
              <ChannelCard key={channel.id} channel={channel} open={open} />
            ))}
          </ul>
        </Shelf>
      )}
      {results.videos.length > 0 && (
        <Shelf title="Videos">
          <VideoGrid videos={results.videos} open={open} label="Videos" />
        </Shelf>
      )}
      {results.playlists.length > 0 && (
        <Shelf title="Playlists">
          <ul className="yt-grid" aria-label="Playlists">
            {results.playlists.map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} open={open} />
            ))}
          </ul>
        </Shelf>
      )}
      {added.length > 0 && <VideoGrid videos={added} open={open} label="More videos" />}
      {results.nextCursor && (
        <button
          type="button"
          className="yt-show-more"
          disabled={loading}
          onClick={() => void more(results.nextCursor as string)}
        >
          {loading && <Spinner label="Loading more results" />}
          More results
        </button>
      )}
    </div>
  );
}
