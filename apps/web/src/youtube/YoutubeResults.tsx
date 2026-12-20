import { useEffect, useState } from "react";
import { find_youtube_videos, type Api } from "@foxytail/sdk";
import type { YoutubeSearchResults } from "@foxytail/contracts";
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
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setResults(null);
    void run(async () => setResults(await find_youtube_videos(api, { q: query })));
  }, [api, run, query]);
  const more = (page: string) =>
    run(async () => {
      setLoading(true);
      try {
        const found = await find_youtube_videos(api, { q: query, cursor: page });
        setResults(
          (current) =>
            current && {
              channels: current.channels,
              playlists: current.playlists,
              videos: [...current.videos, ...found.videos],
              nextCursor: found.nextCursor,
            },
        );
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
      {results.nextCursor && (
        <button
          type="button"
          className="yt-show-more"
          disabled={loading}
          onClick={() => void more(results.nextCursor as string)}
        >
          {loading ? <Spinner label="Loading more results" /> : "More results"}
        </button>
      )}
    </div>
  );
}
