import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  allPages,
  delete_youtube_progress,
  list_youtube_feed,
  list_youtube_history,
  get_youtube_home,
  get_youtube_library,
  find_youtube_videos,
  list_youtube_subscriptions,
  type Api,
} from "@foxytail/sdk";
import type {
  YoutubeChannel,
  YoutubeHome as Home,
  YoutubeLibrary as Library,
  YoutubeSearchResults,
  YoutubeVideo,
} from "@foxytail/contracts";
import { youtubeFeedGroups, youtubeFeedPreview, youtubeRegion } from "@foxytail/features";
import { Button, Loading, useStyles } from "../controls";
import { Text } from "../ThemedText";
import {
  ChannelRow,
  Empty,
  PlaylistRow,
  Shelf,
  VideoGrid,
  VideoRow,
  type OpenView,
} from "./YoutubeCards";

type Run = (work: () => Promise<void>) => Promise<void>;

function deviceRegion() {
  return youtubeRegion(Intl.DateTimeFormat().resolvedOptions().locale);
}

export function YoutubeHome({ api, open, run }: { api: Api; open: OpenView; run: Run }) {
  const [home, setHome] = useState<Home | null>(null);
  const [feed, setFeed] = useState<YoutubeVideo[] | null>(null);
  const [settled, setSettled] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const styles = useStyles();
  useEffect(() => {
    void Promise.all([
      run(async () => setHome(await get_youtube_home(api, { region: deviceRegion() }))),
      run(async () => setFeed((await list_youtube_feed(api)).items)),
    ]).then(() => setSettled(true));
  }, [api, run]);
  const dismiss = (video: YoutubeVideo) =>
    void run(async () => {
      await delete_youtube_progress(api, { id: video.id });
      setHome(
        (current) =>
          current && {
            ...current,
            continueWatching: current.continueWatching.filter((item) => item.id !== video.id),
          },
      );
    });
  if (!settled) return <Loading />;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      {home && home.continueWatching.length > 0 && (
        <Shelf title="Continue watching">
          <VideoRow videos={home.continueWatching} open={open} dismiss={dismiss} />
        </Shelf>
      )}
      {feed && feed.length > 0 && (
        <Shelf
          title="New from subscriptions"
          action={<Button title="All" action={() => open({ kind: "subscriptions" })} />}
        >
          {youtubeFeedGroups(expanded ? feed : feed.slice(0, youtubeFeedPreview)).map((group) => (
            <View key={group.label} style={{ gap: 8 }}>
              <Text accessibilityRole="header" style={styles.label}>
                {group.label}
              </Text>
              <VideoRow videos={group.videos} open={open} />
            </View>
          ))}
          {!expanded && feed.length > youtubeFeedPreview && (
            <View style={styles.row}>
              <Button title="Show more" action={() => setExpanded(true)} />
            </View>
          )}
        </Shelf>
      )}
      {home && home.popular.length > 0 && (
        <Shelf title="Popular">
          <VideoRow videos={home.popular} open={open} />
        </Shelf>
      )}
    </ScrollView>
  );
}

export function YoutubeSubscriptions({ api, open, run }: { api: Api; open: OpenView; run: Run }) {
  const [channels, setChannels] = useState<YoutubeChannel[] | null>(null);
  const [feed, setFeed] = useState<YoutubeVideo[] | null>(null);
  useEffect(() => {
    void run(async () =>
      setChannels(await allPages((query) => list_youtube_subscriptions(api, query))),
    );
    void run(async () => setFeed((await list_youtube_feed(api)).items));
  }, [api, run]);
  if (!channels || !feed) return <Loading />;
  if (!channels.length) return <Empty title="No subscriptions yet" />;
  return (
    <VideoGrid
      videos={feed}
      open={open}
      header={
        <>
          <Shelf title={`${channels.length} channels`}>
            <ChannelRow channels={channels} open={open} />
          </Shelf>
          <Shelf title="Latest" />
        </>
      }
    />
  );
}

export function YoutubeLibrary({ api, open, run }: { api: Api; open: OpenView; run: Run }) {
  const [library, setLibrary] = useState<Library | null>(null);
  useEffect(() => {
    void run(async () => setLibrary(await get_youtube_library(api)));
  }, [api, run]);
  if (!library) return <Loading />;
  if (!library.history.length && !library.liked.length && !library.playlists.length)
    return <Empty title="Nothing saved yet" />;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      {library.history.length > 0 && (
        <Shelf
          title="History"
          action={<Button title="All" action={() => open({ kind: "history" })} />}
        >
          <VideoRow videos={library.history} open={open} />
        </Shelf>
      )}
      {library.liked.length > 0 && (
        <Shelf
          title="Liked videos"
          action={<Button title="All" action={() => open({ kind: "playlist", list: "liked" })} />}
        >
          <VideoRow videos={library.liked} open={open} />
        </Shelf>
      )}
      {library.playlists.length > 0 && (
        <Shelf title="Playlists">
          <PlaylistRow playlists={library.playlists} open={open} />
        </Shelf>
      )}
    </ScrollView>
  );
}

export function YoutubeHistory({ api, open, run }: { api: Api; open: OpenView; run: Run }) {
  const [videos, setVideos] = useState<YoutubeVideo[] | null>(null);
  useEffect(() => {
    void run(async () => setVideos((await list_youtube_history(api)).items));
  }, [api, run]);
  if (!videos) return <Loading />;
  if (!videos.length) return <Empty title="No history yet" />;
  return <VideoGrid videos={videos} open={open} header={<Shelf title="History" />} />;
}

export function YoutubeResults({
  api,
  query,
  open,
  run,
}: {
  api: Api;
  query: string;
  open: OpenView;
  run: Run;
}) {
  const [results, setResults] = useState<YoutubeSearchResults | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setResults(null);
    void run(async () => setResults(await find_youtube_videos(api, { q: query })));
  }, [api, run, query]);
  const more = useCallback(() => {
    const cursor = results?.nextCursor;
    if (!cursor || loading) return;
    setLoading(true);
    void run(async () => {
      try {
        const found = await find_youtube_videos(api, { q: query, cursor });
        setResults(
          (current) =>
            current && {
              ...found,
              channels: current.channels,
              playlists: current.playlists,
              videos: [...current.videos, ...found.videos],
            },
        );
      } finally {
        setLoading(false);
      }
    });
  }, [api, run, query, results?.nextCursor, loading]);
  if (!results) return <Loading />;
  if (!results.videos.length && !results.channels.length && !results.playlists.length)
    return <Empty title={`No results for “${query}”`} />;
  return (
    <VideoGrid
      videos={results.videos}
      open={open}
      more={more}
      footer={loading ? <Loading /> : null}
      header={
        <>
          {results.channels.length > 0 && (
            <Shelf title="Channels">
              <ChannelRow channels={results.channels} open={open} />
            </Shelf>
          )}
          {results.playlists.length > 0 && (
            <Shelf title="Playlists">
              <PlaylistRow playlists={results.playlists} open={open} />
            </Shelf>
          )}
          {results.videos.length > 0 && <Shelf title="Videos" />}
        </>
      }
    />
  );
}
