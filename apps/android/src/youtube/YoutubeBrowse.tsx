import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import {
  youtube_dismiss_progress,
  youtube_feed,
  youtube_history,
  youtube_home,
  youtube_library,
  youtube_search,
  youtube_subscriptions,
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
import { Button, useStyles } from "../controls";
import { Text } from "../ThemedText";
import {
  ChannelRow,
  Empty,
  Loading,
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
  const [expanded, setExpanded] = useState(false);
  const styles = useStyles();
  useEffect(() => {
    void run(async () => setHome(await youtube_home(api, { region: deviceRegion() })));
    void run(async () => setFeed(await youtube_feed(api)));
  }, [api, run]);
  const dismiss = (video: YoutubeVideo) =>
    void run(async () => {
      await youtube_dismiss_progress(api, { id: video.id });
      setHome(
        (current) =>
          current && {
            ...current,
            continue_watching: current.continue_watching.filter((item) => item.id !== video.id),
          },
      );
    });
  if (!home && !feed) return <Loading />;
  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 32 }}>
      {home && home.continue_watching.length > 0 && (
        <Shelf title="Continue watching">
          <VideoRow videos={home.continue_watching} open={open} dismiss={dismiss} />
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
    void run(async () => setChannels(await youtube_subscriptions(api)));
    void run(async () => setFeed(await youtube_feed(api)));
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
    void run(async () => setLibrary(await youtube_library(api)));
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
    void run(async () => setVideos(await youtube_history(api)));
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
    void run(async () => setResults(await youtube_search(api, { q: query })));
  }, [api, run, query]);
  const more = useCallback(() => {
    const page = results?.next;
    if (!page || loading) return;
    setLoading(true);
    void run(async () => {
      try {
        const found = await youtube_search(api, { q: query, page });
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
  }, [api, run, query, results?.next, loading]);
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
