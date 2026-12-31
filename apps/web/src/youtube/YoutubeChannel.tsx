import { useEffect, useEffectEvent, useState } from "react";
import {
  get_youtube_channel,
  get_youtube_channel_playlists,
  get_youtube_channel_videos,
  update_youtube_subscription,
  type Api,
} from "@foxytail/sdk";
import type { YoutubeChannelPage, YoutubePlaylist, YoutubeVideo } from "@foxytail/contracts";
import {
  youtubeChannelTabs,
  youtubeSubscribers,
  youtubeVideoCount,
  type YoutubeChannelTab,
} from "@foxytail/features";
import { Icon } from "../Icon";
import { InfiniteScroll } from "../InfiniteScroll";
import { StableLabel } from "../StableLabel";
import { TabIndicator } from "../TabIndicator";
import { Avatar, PlaylistCard, VideoGrid, YoutubeSkeleton, type OpenView } from "./YoutubeCards";

type Run = (work: () => Promise<void>) => Promise<void>;
type Listing =
  | { kind: "videos"; items: YoutubeVideo[]; next: string | null }
  | { kind: "playlists"; items: YoutubePlaylist[]; next: string | null };

export function YoutubeChannel({
  api,
  channel,
  tab,
  open,
  replace,
  run,
}: {
  api: Api;
  channel: string;
  tab: YoutubeChannelTab;
  open: OpenView;
  replace: OpenView;
  run: Run;
}) {
  const [page, setPage] = useState<YoutubeChannelPage | null>(null);
  const [listing, setListing] = useState<Listing | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setPage(null);
    void run(async () => setPage(await get_youtube_channel(api, { id: channel })));
  }, [api, run, channel]);
  const id = page?.channel.id;
  const load = (cursor: string | null) =>
    run(async () => {
      if (!id || !page) return;
      setLoading(true);
      try {
        const query = cursor ? { cursor } : {};
        if (tab === "playlists") {
          const found = await get_youtube_channel_playlists(api, { id }, query);
          setListing((current) => ({
            kind: "playlists",
            items: [
              ...(cursor && current?.kind === "playlists" ? current.items : []),
              ...found.items,
            ],
            next: found.nextCursor ?? null,
          }));
        } else {
          const found =
            tab === "videos" && !cursor
              ? page.videos
              : await get_youtube_channel_videos(api, { id }, { kind: tab, ...query });
          setListing((current) => ({
            kind: "videos",
            items: [...(cursor && current?.kind === "videos" ? current.items : []), ...found.items],
            next: found.nextCursor ?? null,
          }));
        }
      } finally {
        setLoading(false);
      }
    });
  const loadFirst = useEffectEvent(() => {
    setListing(null);
    void load(null);
  });
  useEffect(() => {
    if (id) loadFirst();
  }, [id, tab]);
  if (!page) return <YoutubeSkeleton />;
  const { channel: details } = page;
  const subscribe = () =>
    run(async () => {
      setBusy(true);
      try {
        const result = await update_youtube_subscription(
          api,
          { id: details.id },
          { subscribed: !page.subscribed },
        );
        setPage({ ...page, subscribed: result.subscribed });
      } finally {
        setBusy(false);
      }
    });
  return (
    <div className="yt-channel">
      {details.banner && (
        <div className="yt-banner" aria-hidden="true">
          <img src={details.banner} alt="" />
        </div>
      )}
      <header className="yt-channel-header">
        <Avatar src={details.avatar} large />
        <div>
          <h1>{details.title}</h1>
          <p className="yt-channel-facts">
            {[
              details.handle,
              details.subscriberCount !== null && details.subscriberCount !== undefined
                ? youtubeSubscribers(details.subscriberCount)
                : null,
              details.videoCount !== null && details.videoCount !== undefined
                ? youtubeVideoCount(details.videoCount)
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {details.description && <p className="yt-channel-about">{details.description}</p>}
        </div>
        <button
          type="button"
          className={page.subscribed ? "yt-subscribe yt-subscribed" : "yt-subscribe primary"}
          aria-pressed={page.subscribed}
          disabled={busy}
          onClick={() => void subscribe()}
        >
          <Icon name={page.subscribed ? "bellRing" : "bell"} />
          <StableLabel
            value={page.subscribed ? "Subscribed" : "Subscribe"}
            options={["Subscribe", "Subscribed"]}
          />
        </button>
      </header>
      <nav className="view-tabs" aria-label="Channel">
        <TabIndicator />
        {(Object.keys(youtubeChannelTabs) as YoutubeChannelTab[]).map((name) => (
          <button
            key={name}
            aria-current={tab === name ? "page" : undefined}
            onClick={() => replace({ kind: "channel", channel, tab: name })}
          >
            {youtubeChannelTabs[name]}
          </button>
        ))}
      </nav>
      {listing === null ? (
        <YoutubeSkeleton />
      ) : listing.items.length === 0 ? (
        <div className="empty-state">
          <Icon name={tab === "playlists" ? "chapters" : "youtube"} />
          <h2>Nothing here yet</h2>
        </div>
      ) : listing.kind === "videos" ? (
        <VideoGrid videos={listing.items} open={open} label={youtubeChannelTabs[tab]} />
      ) : (
        <ul className="yt-grid" aria-label="Playlists">
          {listing.items.map((playlist) => (
            <PlaylistCard key={playlist.id} playlist={playlist} open={open} />
          ))}
        </ul>
      )}
      {listing?.next && (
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
