import { useEffect, useState } from "react";
import { get_youtube_playlist, type Api } from "@foxytail/sdk";
import type { YoutubePlaylist as Playlist, YoutubeVideo } from "@foxytail/contracts";
import { youtubeVideoCount } from "@foxytail/features";
import { Icon } from "../Icon";
import { InfiniteScroll } from "../InfiniteScroll";
import { VideoCard, YoutubeSkeleton, type OpenView } from "./YoutubeCards";

type Listing = { playlist: Playlist | null; items: YoutubeVideo[]; next: string | null };

export function YoutubePlaylist({
  api,
  list,
  open,
  run,
}: {
  api: Api;
  list: string;
  open: OpenView;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const load = (cursor: string | null) =>
    run(async () => {
      setLoading(true);
      try {
        const found = await get_youtube_playlist(api, { id: list }, cursor ? { cursor } : {});
        setListing((current) => ({
          playlist: found.playlist ?? null,
          items: [...(cursor && current ? current.items : []), ...found.items],
          next: found.nextCursor ?? null,
        }));
      } finally {
        setLoading(false);
      }
    });
  useEffect(() => {
    setListing(null);
    void run(async () => {
      const found = await get_youtube_playlist(api, { id: list });
      setListing({
        playlist: found.playlist ?? null,
        items: found.items,
        next: found.nextCursor ?? null,
      });
    });
  }, [api, run, list]);
  if (!listing) return <YoutubeSkeleton />;
  const first = listing.items[0];
  const title = listing.playlist?.title ?? "Liked videos";
  return (
    <div className="yt-playlist">
      <header className="yt-playlist-header">
        {(listing.playlist?.thumbnail ?? first?.thumbnail) && (
          <span className="yt-thumb" aria-hidden="true">
            <img src={listing.playlist?.thumbnail ?? first?.thumbnail ?? undefined} alt="" />
          </span>
        )}
        <div>
          <h1>{title}</h1>
          <p className="yt-channel-facts">
            {[
              listing.playlist?.channelTitle,
              listing.playlist?.itemCount !== null && listing.playlist?.itemCount !== undefined
                ? youtubeVideoCount(listing.playlist.itemCount)
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {listing.playlist?.description && (
            <p className="yt-channel-about">{listing.playlist.description}</p>
          )}
          {first && (
            <button
              type="button"
              className="primary button-with-icon"
              onClick={() => open({ kind: "watch", video: first.id, list, start: null })}
            >
              <Icon name="play" filled />
              Play all
            </button>
          )}
        </div>
      </header>
      {listing.items.length ? (
        <ol className="yt-list yt-list-wide" aria-label={title}>
          {listing.items.map((video, index) => (
            <VideoCard
              key={`${video.id}-${index}`}
              video={video}
              open={open}
              list={list}
              compact
              index={index + 1}
            />
          ))}
        </ol>
      ) : (
        <div className="empty-state">
          <Icon name="chapters" />
          <h2>This playlist is empty</h2>
        </div>
      )}
      {listing.next && (
        <InfiniteScroll
          cursor={listing.next}
          loading={loading}
          label="Loading more"
          onMore={() => void load(listing.next)}
        />
      )}
    </div>
  );
}
