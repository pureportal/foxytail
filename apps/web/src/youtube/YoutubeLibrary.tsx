import { useEffect, useMemo, useState } from "react";
import {
  allPages,
  list_youtube_history,
  get_youtube_library,
  list_youtube_subscriptions,
  type Api,
} from "@foxytail/sdk";
import type { YoutubeChannel, YoutubeLibrary as Library, YoutubeVideo } from "@foxytail/contracts";
import { Icon } from "../Icon";
import { SearchField } from "../SearchField";
import {
  ChannelCard,
  PlaylistCard,
  Shelf,
  VideoGrid,
  VideoRow,
  YoutubeSkeleton,
  type OpenView,
} from "./YoutubeCards";

type Run = (work: () => Promise<void>) => Promise<void>;

export function YoutubeLibrary({ api, open, run }: { api: Api; open: OpenView; run: Run }) {
  const [library, setLibrary] = useState<Library | null>(null);
  useEffect(() => {
    void run(async () => setLibrary(await get_youtube_library(api)));
  }, [api, run]);
  if (!library) return <YoutubeSkeleton />;
  const empty = !library.history.length && !library.liked.length && !library.playlists.length;
  if (empty)
    return (
      <div className="empty-state">
        <Icon name="library" />
        <h2>Nothing saved yet</h2>
      </div>
    );
  return (
    <div className="yt-home">
      {library.history.length > 0 && (
        <Shelf
          title="History"
          action={
            <button type="button" onClick={() => open({ kind: "history" })}>
              See all
            </button>
          }
        >
          <VideoRow videos={library.history} open={open} label="History" />
        </Shelf>
      )}
      {library.liked.length > 0 && (
        <Shelf
          title="Liked videos"
          action={
            <button type="button" onClick={() => open({ kind: "playlist", list: "liked" })}>
              See all
            </button>
          }
        >
          <VideoRow videos={library.liked} open={open} label="Liked videos" />
        </Shelf>
      )}
      {library.playlists.length > 0 && (
        <Shelf title="Playlists">
          <ul className="yt-grid" aria-label="Playlists">
            {library.playlists.map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} open={open} />
            ))}
          </ul>
        </Shelf>
      )}
    </div>
  );
}

export function YoutubeHistory({ api, open, run }: { api: Api; open: OpenView; run: Run }) {
  const [videos, setVideos] = useState<YoutubeVideo[] | null>(null);
  useEffect(() => {
    void run(async () => setVideos((await list_youtube_history(api)).items));
  }, [api, run]);
  return (
    <Shelf title="History">
      {videos ? <VideoGrid videos={videos} open={open} label="History" /> : <YoutubeSkeleton />}
    </Shelf>
  );
}

export function YoutubeSubscriptions({ api, open, run }: { api: Api; open: OpenView; run: Run }) {
  const [channels, setChannels] = useState<YoutubeChannel[] | null>(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    void run(async () =>
      setChannels(await allPages((query) => list_youtube_subscriptions(api, query))),
    );
  }, [api, run]);
  const shown = useMemo(() => {
    const text = filter.trim().toLocaleLowerCase();
    return (channels ?? []).filter((channel) => channel.title.toLocaleLowerCase().includes(text));
  }, [channels, filter]);
  if (!channels) return <YoutubeSkeleton />;
  if (!channels.length)
    return (
      <div className="empty-state">
        <Icon name="bell" />
        <h2>No subscriptions yet</h2>
      </div>
    );
  return (
    <Shelf
      title={`${channels.length} channels`}
      action={
        channels.length > 12 && (
          <SearchField label="Filter channels" value={filter} onChange={setFilter} />
        )
      }
    >
      <ul className="yt-channels" aria-label="Subscriptions">
        {shown.map((channel) => (
          <ChannelCard key={channel.id} channel={channel} open={open} />
        ))}
      </ul>
    </Shelf>
  );
}
