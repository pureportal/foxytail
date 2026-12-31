import { useCallback, useEffect, useState, type ReactNode } from "react";
import { FlatList, Image, Linking, Platform, View } from "react-native";
import {
  get_youtube_channel,
  get_youtube_channel_playlists,
  get_youtube_channel_videos,
  get_youtube_playlist,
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
import { Button, Loading, useStyles } from "../controls";
import { Text } from "../ThemedText";
import { textStyles } from "../typography";
import { Empty, PlaylistCard, VideoGrid, cardSpace, type OpenView } from "./YoutubeCards";
import { subscribeLabels, watchUrl } from "./YoutubeWatch";
import { gridWindow } from "../gridWindow";
import { useCardColumns } from "../useCardColumns";

type Run = (work: () => Promise<void>) => Promise<void>;

type Listing =
  | { kind: "videos"; items: YoutubeVideo[]; next: string | null }
  | { kind: "playlists"; items: YoutubePlaylist[]; next: string | null };

const avatarSize = Platform.isTV ? 96 : 72;

function ChannelHeader({
  page,
  tab,
  busy,
  subscribe,
  select,
}: {
  page: YoutubeChannelPage;
  tab: YoutubeChannelTab;
  busy: boolean;
  subscribe: () => void;
  select: (tab: YoutubeChannelTab) => void;
}) {
  const styles = useStyles();
  const { channel } = page;
  const meta = [
    channel.handle,
    channel.subscriberCount ? youtubeSubscribers(channel.subscriberCount) : null,
    channel.videoCount ? youtubeVideoCount(channel.videoCount) : null,
  ].filter(Boolean);
  return (
    <View style={{ gap: 12, marginBottom: 12 }}>
      <View style={[styles.row, { gap: 16 }]}>
        {channel.avatar && (
          <Image
            accessible={false}
            source={{ uri: channel.avatar }}
            style={{ width: avatarSize, height: avatarSize, borderRadius: avatarSize / 2 }}
          />
        )}
        <View style={{ flex: 1, minWidth: 200, gap: 4 }}>
          <Text accessibilityRole="header" numberOfLines={2} style={textStyles.title}>
            {channel.title}
          </Text>
          {meta.length > 0 && <Text style={styles.muted}>{meta.join(" · ")}</Text>}
        </View>
        <Button
          preferredFocus
          primary={!page.subscribed}
          selected={page.subscribed}
          disabled={busy}
          title={page.subscribed ? "Subscribed" : "Subscribe"}
          alternatives={subscribeLabels}
          action={subscribe}
        />
      </View>
      <View accessibilityRole="tablist" style={styles.row}>
        {(Object.keys(youtubeChannelTabs) as YoutubeChannelTab[]).map((name) => (
          <Button
            key={name}
            title={youtubeChannelTabs[name]}
            selected={tab === name}
            action={() => select(name)}
          />
        ))}
      </View>
    </View>
  );
}

function PlaylistGrid({
  playlists,
  open,
  header,
  more,
}: {
  playlists: YoutubePlaylist[];
  open: OpenView;
  header: ReactNode;
  more: () => void;
}) {
  const columns = useCardColumns(cardSpace);
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      key={columns}
      data={playlists}
      numColumns={columns}
      {...gridWindow}
      keyExtractor={(playlist) => playlist.id}
      onEndReached={more}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={<>{header}</>}
      ListEmptyComponent={<Empty title="Nothing here yet" />}
      renderItem={({ item }) => <PlaylistCard playlist={item} open={open} />}
    />
  );
}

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
  const load = useCallback(
    (current: YoutubeChannelPage, cursor: string | null) =>
      run(async () => {
        const id = current.channel.id;
        const query = cursor ? { cursor } : {};
        setLoading(true);
        try {
          if (tab === "playlists") {
            const found = await get_youtube_channel_playlists(api, { id }, query);
            setListing((previous) => ({
              kind: "playlists",
              items: [
                ...(cursor && previous?.kind === "playlists" ? previous.items : []),
                ...found.items,
              ],
              next: found.nextCursor ?? null,
            }));
            return;
          }
          const found =
            tab === "videos" && !cursor
              ? current.videos
              : await get_youtube_channel_videos(api, { id }, { kind: tab, ...query });
          setListing((previous) => ({
            kind: "videos",
            items: [
              ...(cursor && previous?.kind === "videos" ? previous.items : []),
              ...found.items,
            ],
            next: found.nextCursor ?? null,
          }));
        } finally {
          setLoading(false);
        }
      }),
    [api, run, tab],
  );
  useEffect(() => {
    setListing(null);
    if (page) void load(page, null);
  }, [page?.channel.id, load]);
  if (!page) return <Loading />;
  const subscribe = () =>
    void run(async () => {
      setBusy(true);
      try {
        const result = await update_youtube_subscription(
          api,
          { id: page.channel.id },
          { subscribed: !page.subscribed },
        );
        setPage({ ...page, subscribed: result.subscribed });
      } finally {
        setBusy(false);
      }
    });
  const more = () => {
    if (listing?.next && !loading) void load(page, listing.next);
  };
  const header = (
    <ChannelHeader
      page={page}
      tab={tab}
      busy={busy}
      subscribe={subscribe}
      select={(next) => replace({ kind: "channel", channel, tab: next })}
    />
  );
  if (!listing)
    return (
      <View>
        {header}
        <Loading />
      </View>
    );
  if (listing.kind === "playlists")
    return <PlaylistGrid playlists={listing.items} open={open} header={header} more={more} />;
  return (
    <VideoGrid
      videos={listing.items}
      open={open}
      more={more}
      header={header}
      footer={
        loading ? <Loading /> : listing.items.length ? null : <Empty title="Nothing here yet" />
      }
    />
  );
}

export function YoutubePlaylistView({
  api,
  list,
  open,
  run,
}: {
  api: Api;
  list: string;
  open: OpenView;
  run: Run;
}) {
  const styles = useStyles();
  const [items, setItems] = useState<YoutubeVideo[] | null>(null);
  const [playlist, setPlaylist] = useState<YoutubePlaylist | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(
    (cursor: string | null) =>
      run(async () => {
        setLoading(true);
        try {
          const found = await get_youtube_playlist(api, { id: list }, cursor ? { cursor } : {});
          setPlaylist(found.playlist ?? null);
          setItems((current) => [...(cursor && current ? current : []), ...found.items]);
          setNext(found.nextCursor ?? null);
        } finally {
          setLoading(false);
        }
      }),
    [api, run, list],
  );
  useEffect(() => {
    setItems(null);
    void load(null);
  }, [load]);
  if (!items) return <Loading />;
  const title = playlist?.title ?? "Liked videos";
  const first = items[0];
  const openInList: OpenView = (view) =>
    open(view.kind === "watch" ? { ...view, list: list === "liked" ? null : list } : view);
  return (
    <VideoGrid
      videos={items}
      open={openInList}
      more={() => {
        if (next && !loading) void load(next);
      }}
      footer={
        loading ? <Loading /> : items.length ? null : <Empty title="This playlist is empty" />
      }
      header={
        <View style={{ gap: 8, marginBottom: 12 }}>
          <Text accessibilityRole="header" numberOfLines={2} style={textStyles.title}>
            {title}
          </Text>
          {playlist?.channelTitle && <Text style={styles.muted}>{playlist.channelTitle}</Text>}
          {first && (
            <View style={styles.row}>
              <Button
                primary
                preferredFocus
                icon="play"
                title="Play all"
                action={() =>
                  void run(() =>
                    Linking.openURL(watchUrl(first.id, null, list === "liked" ? null : list)),
                  )
                }
              />
            </View>
          )}
        </View>
      }
    />
  );
}
