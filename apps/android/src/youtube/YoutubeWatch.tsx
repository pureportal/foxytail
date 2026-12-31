import { useEffect, useState } from "react";
import { Image, Linking, Platform, ScrollView, Share, View } from "react-native";
import {
  get_youtube_playlist,
  rate_youtube_video,
  update_youtube_subscription,
  get_youtube_video,
  type Api,
} from "@foxytail/sdk";
import type { YoutubePlaylistPage, YoutubeRating, YoutubeVideoDetail } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  youtubeCount,
  youtubeDuration,
  youtubeMeta,
  youtubeRemaining,
  youtubeResume,
  youtubeShareUrl,
  youtubeSubscribers,
} from "@foxytail/features";
import { Button, IconButton, Loading, useStyles } from "../controls";
import Media from "../specs/NativeMedia";
import { Text } from "../ThemedText";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { Shelf, VideoRow, type OpenView } from "./YoutubeCards";

const tv = Platform.isTV;
const shareLabels = ["Share", "Copied"];
export const subscribeLabels = ["Subscribe", "Subscribed"];

export function watchUrl(video: string, start: number | null, list: string | null) {
  const params = new URLSearchParams({ v: video });
  if (list) params.set("list", list);
  if (start) params.set("t", `${start}s`);
  return `https://www.youtube.com/watch?${params}`;
}

function Chapters({ detail, play }: { detail: YoutubeVideoDetail; play: (start: number) => void }) {
  if (!detail.chapters.length) return null;
  return (
    <Shelf title="Chapters">
      <ScrollView horizontal showsHorizontalScrollIndicator={false}>
        {detail.chapters.map((chapter) => (
          <Button
            key={chapter.startSeconds}
            title={`${youtubeDuration(chapter.startSeconds)}  ${chapter.title}`}
            action={() => play(chapter.startSeconds)}
          />
        ))}
      </ScrollView>
    </Shelf>
  );
}

function Description({ text }: { text: string }) {
  const palette = usePalette();
  const [expanded, setExpanded] = useState(false);
  if (!text.trim()) return null;
  const long = text.length > 280 || text.split("\n").length > 4;
  return (
    <View style={{ gap: 4, maxWidth: 900 }}>
      <Text
        numberOfLines={expanded ? undefined : 4}
        style={[textStyles.body, { color: palette.muted }]}
      >
        {text}
      </Text>
      {long && (
        <View style={{ alignSelf: "flex-start" }}>
          <Button
            title={expanded ? "Show less" : "Show more"}
            action={() => setExpanded(!expanded)}
          />
        </View>
      )}
    </View>
  );
}

export function YoutubeWatch({
  api,
  video,
  list,
  start,
  open,
  run,
}: {
  api: Api;
  video: string;
  list: string | null;
  start: number | null;
  open: OpenView;
  run: (work: () => Promise<void>) => Promise<void>;
}) {
  const { theme } = useTheme();
  const styles = useStyles();
  const palette = usePalette();
  const [detail, setDetail] = useState<YoutubeVideoDetail | null>(null);
  const [queue, setQueue] = useState<YoutubePlaylistPage | null>(null);
  const [queueSettled, setQueueSettled] = useState(list === null);
  const [busy, setBusy] = useState(false);
  const [shared, setShared] = useState(false);
  useEffect(() => {
    setDetail(null);
    setShared(false);
    void run(async () => setDetail(await get_youtube_video(api, { id: video })));
  }, [api, run, video]);
  useEffect(() => {
    let active = true;
    setQueue(null);
    setQueueSettled(list === null);
    if (list)
      void run(async () => {
        const found = await get_youtube_playlist(api, { id: list });
        if (active) setQueue(found);
      }).finally(() => active && setQueueSettled(true));
    return () => {
      active = false;
    };
  }, [api, run, list]);
  if (!detail) return <Loading />;
  const resume = start ?? youtubeResume(detail.video);
  const remaining = start === null ? youtubeRemaining(detail.video) : null;
  const play = (seconds: number | null) =>
    void run(() => Linking.openURL(watchUrl(video, seconds, list)));
  const change = (work: () => Promise<YoutubeVideoDetail>) =>
    run(async () => {
      setBusy(true);
      try {
        setDetail(await work());
      } finally {
        setBusy(false);
      }
    });
  const rate = (rating: YoutubeRating) =>
    change(async () => {
      const next = detail.rating === rating ? "none" : rating;
      await rate_youtube_video(api, { id: video }, { rating: next });
      const likes = detail.likeCount;
      return {
        ...detail,
        rating: next,
        likeCount:
          likes === null || likes === undefined
            ? likes
            : likes + (next === "like" ? 1 : 0) - (detail.rating === "like" ? 1 : 0),
      };
    });
  const subscribe = () =>
    change(async () => {
      const result = await update_youtube_subscription(
        api,
        { id: detail.channel.id },
        { subscribed: !detail.subscribed },
      );
      return { ...detail, subscribed: result.subscribed };
    });
  const share = () =>
    void run(async () => {
      const link = youtubeShareUrl(video, resume);
      if (!tv) {
        await Share.share({ title: detail.video.title, message: link });
        return;
      }
      await Media.copyText(link);
      setShared(true);
    });
  const upNext = queue?.items.filter((item) => item.id !== video) ?? [];
  const width = tv ? 480 : undefined;
  return (
    <ScrollView contentContainerStyle={{ gap: tv ? 24 : 16, paddingBottom: 32 }}>
      <View style={{ flexDirection: tv ? "row" : "column", gap: tv ? 32 : 16 }}>
        <View
          style={{
            width,
            aspectRatio: 16 / 9,
            borderRadius: themeMetrics(theme).panelRadius,
            overflow: "hidden",
            backgroundColor: palette.raised,
          }}
        >
          {detail.video.thumbnail && (
            <Image
              accessible={false}
              source={{ uri: detail.video.thumbnail }}
              resizeMode="cover"
              style={{ width: "100%", height: "100%" }}
            />
          )}
        </View>
        <View style={{ flex: tv ? 1 : undefined, gap: 12, justifyContent: "center" }}>
          <Text accessibilityRole="header" numberOfLines={3} style={textStyles.title}>
            {detail.video.title}
          </Text>
          <Text style={styles.muted}>{youtubeMeta(detail.video)}</Text>
          <View style={[styles.row, { gap: 4 }]}>
            {resume ? (
              <>
                <Button
                  primary
                  preferredFocus
                  icon="play"
                  title={remaining ? `Resume · ${remaining}` : "Resume"}
                  action={() => play(resume)}
                />
                <Button title="Play from start" action={() => play(null)} />
              </>
            ) : (
              <Button
                primary
                preferredFocus
                icon="play"
                title={detail.video.live === "live" ? "Watch live" : "Play"}
                action={() => play(null)}
              />
            )}
          </View>
          <View style={[styles.row, { gap: 8 }]}>
            <Button
              title={detail.channel.title}
              label={`Open channel ${detail.channel.title}`}
              action={() => open({ kind: "channel", channel: detail.channel.id, tab: "videos" })}
            />
            <Button
              title={detail.subscribed ? "Subscribed" : "Subscribe"}
              alternatives={subscribeLabels}
              selected={detail.subscribed}
              disabled={busy}
              action={() => void subscribe()}
            />
            <IconButton
              icon="thumbsUp"
              label="Like"
              active={detail.rating === "like"}
              disabled={busy}
              action={() => void rate("like")}
            />
            {detail.likeCount !== null && detail.likeCount !== undefined && (
              <Text style={[styles.muted, { minWidth: 36, fontVariant: ["tabular-nums"] }]}>
                {youtubeCount(detail.likeCount)}
              </Text>
            )}
            <IconButton
              icon="thumbsDown"
              label="Dislike"
              active={detail.rating === "dislike"}
              disabled={busy}
              action={() => void rate("dislike")}
            />
            <Button
              title={shared ? "Copied" : "Share"}
              alternatives={tv ? shareLabels : []}
              action={share}
            />
          </View>
          {detail.channel.subscriberCount ? (
            <Text style={styles.muted}>{youtubeSubscribers(detail.channel.subscriberCount)}</Text>
          ) : null}
        </View>
      </View>
      <Chapters detail={detail} play={play} />
      <Description text={detail.description} />
      {upNext.length > 0 && (
        <Shelf title={queue?.playlist?.title ?? "Liked videos"}>
          <VideoRow
            videos={upNext}
            open={(next) => open(next.kind === "watch" ? { ...next, list } : next)}
          />
        </Shelf>
      )}
      {queueSettled && detail.moreFromChannel.length > 0 && (
        <Shelf title={`More from ${detail.channel.title}`}>
          <VideoRow videos={detail.moreFromChannel} open={open} />
        </Shelf>
      )}
    </ScrollView>
  );
}
