import { memo, useState, type ReactNode } from "react";
import { FlatList, Image, Platform, Pressable, View } from "react-native";
import type { YoutubeChannel, YoutubePlaylist, YoutubeVideo } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  youtubeDuration,
  youtubeMeta,
  youtubeProgress,
  youtubeSubscribers,
  youtubeVideoCount,
  type YoutubeView,
} from "@foxytail/features";
import { useActionMenu } from "../ActionMenu";
import { Icon } from "../Icon";
import { Text } from "../ThemedText";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { gridWindow } from "../gridWindow";
import { useCardColumns } from "../useCardColumns";

export type OpenView = (view: YoutubeView) => void;

const tv = Platform.isTV;
const cardWidth = tv ? 236 : 248;
export const cardSpace = cardWidth + 16;

function FocusCard({
  label,
  width,
  action,
  pressProps,
  children,
}: {
  label: string;
  width: number;
  action: () => void;
  pressProps?: ReturnType<typeof useActionMenu>["pressProps"];
  children: (focused: boolean) => ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      {...pressProps}
      onPress={action}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={({ pressed }) => ({
        width,
        gap: 8,
        padding: 4,
        transform: [{ scale: focused ? 1.04 : pressed ? 0.97 : 1 }],
      })}
    >
      {children(focused)}
    </Pressable>
  );
}

function Thumbnail({
  uri,
  width,
  focused,
  round = false,
  children,
}: {
  uri: string | null | undefined;
  width: number;
  focused: boolean;
  round?: boolean;
  children?: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const height = round ? width : (width * 9) / 16;
  return (
    <View
      style={{
        width,
        height,
        borderRadius: round ? width / 2 : themeMetrics(theme).radius,
        overflow: "hidden",
        backgroundColor: palette.raised,
        borderWidth: 2,
        borderColor: focused ? palette.accent : "transparent",
      }}
    >
      {uri && (
        <Image
          accessible={false}
          source={{ uri }}
          resizeMode="cover"
          resizeMethod="resize"
          style={{ width: "100%", height: "100%" }}
        />
      )}
      {children}
    </View>
  );
}

function Badge({ text, live }: { text: string; live: boolean }) {
  return (
    <View
      style={{
        position: "absolute",
        right: 6,
        bottom: 8,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        backgroundColor: live ? "#cc0000" : "rgba(0,0,0,0.8)",
      }}
    >
      <Text style={[textStyles.small, { fontSize: 12, lineHeight: 16, color: "#ffffff" }]}>
        {text}
      </Text>
    </View>
  );
}

export const VideoCard = memo(function VideoCard({
  video,
  open,
  width = cardWidth,
  dismiss,
}: {
  video: YoutubeVideo;
  open: OpenView;
  width?: number;
  dismiss?: (video: YoutubeVideo) => void;
}) {
  const palette = usePalette();
  const { pressProps, menu } = useActionMenu(video.title, () => [
    {
      title: progress !== null ? "Resume" : "Play",
      icon: "play",
      action: watch,
    },
    {
      title: "Go to channel",
      icon: "youtube",
      action: () => open({ kind: "channel", channel: video.channelId, tab: "videos" }),
    },
    ...(dismiss
      ? [
          {
            title: "Remove from Continue watching",
            icon: "close" as const,
            destructive: true,
            action: () => dismiss(video),
          },
        ]
      : []),
  ]);
  const progress = youtubeProgress(video);
  const watch = () => open({ kind: "watch", video: video.id, list: null, start: null });
  const badge =
    video.live === "live"
      ? "LIVE"
      : video.durationSeconds
        ? youtubeDuration(video.durationSeconds)
        : null;
  return (
    <>
      <FocusCard
        label={`${video.title}, ${video.channelTitle}`}
        width={width}
        action={watch}
        pressProps={pressProps}
      >
        {(focused) => (
          <>
            <Thumbnail uri={video.thumbnail} width={width - 8} focused={focused}>
              {badge && <Badge text={badge} live={video.live === "live"} />}
              {progress !== null && (
                <View
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    bottom: 0,
                    height: 4,
                    backgroundColor: "rgba(255,255,255,0.3)",
                  }}
                >
                  <View
                    style={{ width: `${progress}%`, height: "100%", backgroundColor: "#ff0033" }}
                  />
                </View>
              )}
            </Thumbnail>
            <View style={{ gap: 2 }}>
              <Text
                numberOfLines={2}
                style={[textStyles.label, { color: focused ? palette.accent : palette.text }]}
              >
                {video.title}
              </Text>
              <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                {video.channelTitle}
              </Text>
              <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                {youtubeMeta(video)}
              </Text>
            </View>
          </>
        )}
      </FocusCard>
      {menu}
    </>
  );
});

export function ChannelCard({ channel, open }: { channel: YoutubeChannel; open: OpenView }) {
  const palette = usePalette();
  const size = tv ? 80 : 88;
  const meta = [
    channel.subscriberCount ? youtubeSubscribers(channel.subscriberCount) : null,
    channel.videoCount ? youtubeVideoCount(channel.videoCount) : null,
  ].filter(Boolean);
  return (
    <FocusCard
      label={channel.title}
      width={size + 48}
      action={() => open({ kind: "channel", channel: channel.id, tab: "videos" })}
    >
      {(focused) => (
        <View style={{ alignItems: "center", gap: 6 }}>
          <Thumbnail uri={channel.avatar} width={size} focused={focused} round />
          <Text
            numberOfLines={2}
            style={[
              textStyles.small,
              {
                fontWeight: "600",
                textAlign: "center",
                color: focused ? palette.accent : palette.text,
              },
            ]}
          >
            {channel.title}
          </Text>
          {meta.length > 0 && (
            <Text
              numberOfLines={1}
              style={[textStyles.small, { fontSize: 12, color: palette.muted }]}
            >
              {meta[0]}
            </Text>
          )}
        </View>
      )}
    </FocusCard>
  );
}

export function PlaylistCard({
  playlist,
  open,
  width = cardWidth,
}: {
  playlist: YoutubePlaylist;
  open: OpenView;
  width?: number;
}) {
  const palette = usePalette();
  return (
    <FocusCard
      label={playlist.title}
      width={width}
      action={() => open({ kind: "playlist", list: playlist.id })}
    >
      {(focused) => (
        <>
          <Thumbnail uri={playlist.thumbnail} width={width - 8} focused={focused}>
            <View
              style={{
                position: "absolute",
                top: 0,
                right: 0,
                bottom: 0,
                width: "36%",
                alignItems: "center",
                justifyContent: "center",
                gap: 4,
                backgroundColor: "rgba(0,0,0,0.72)",
              }}
            >
              <Icon name="collections" size={20} color="#ffffff" />
              {playlist.itemCount !== null && playlist.itemCount !== undefined && (
                <Text style={[textStyles.small, { color: "#ffffff" }]}>{playlist.itemCount}</Text>
              )}
            </View>
          </Thumbnail>
          <View style={{ gap: 2 }}>
            <Text
              numberOfLines={2}
              style={[textStyles.label, { color: focused ? palette.accent : palette.text }]}
            >
              {playlist.title}
            </Text>
            {playlist.channelTitle && (
              <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                {playlist.channelTitle}
              </Text>
            )}
          </View>
        </>
      )}
    </FocusCard>
  );
}

export function Shelf({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <View style={{ gap: 8, marginBottom: tv ? 24 : 16 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Text accessibilityRole="header" style={[textStyles.section, { flex: 1 }]}>
          {title}
        </Text>
        {action}
      </View>
      {children}
    </View>
  );
}

export function VideoRow({
  videos,
  open,
  dismiss,
}: {
  videos: YoutubeVideo[];
  open: OpenView;
  dismiss?: (video: YoutubeVideo) => void;
}) {
  return (
    <FlatList
      horizontal
      data={videos}
      keyExtractor={(video) => video.id}
      showsHorizontalScrollIndicator={false}
      initialNumToRender={tv ? 5 : 3}
      windowSize={5}
      removeClippedSubviews={!Platform.isTV}
      renderItem={({ item }) => <VideoCard video={item} open={open} dismiss={dismiss} />}
    />
  );
}

export function ChannelRow({ channels, open }: { channels: YoutubeChannel[]; open: OpenView }) {
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      horizontal
      data={channels}
      keyExtractor={(channel) => channel.id}
      showsHorizontalScrollIndicator={false}
      initialNumToRender={8}
      renderItem={({ item }) => <ChannelCard channel={item} open={open} />}
    />
  );
}

export function PlaylistRow({ playlists, open }: { playlists: YoutubePlaylist[]; open: OpenView }) {
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      horizontal
      data={playlists}
      keyExtractor={(playlist) => playlist.id}
      showsHorizontalScrollIndicator={false}
      initialNumToRender={tv ? 5 : 3}
      renderItem={({ item }) => <PlaylistCard playlist={item} open={open} />}
    />
  );
}

export function VideoGrid({
  videos,
  open,
  header,
  footer,
  more,
}: {
  videos: YoutubeVideo[];
  open: OpenView;
  header?: ReactNode;
  footer?: ReactNode;
  more?: () => void;
}) {
  const columns = useCardColumns(cardSpace);
  return (
    <FlatList
      key={columns}
      data={videos}
      numColumns={columns}
      keyExtractor={(video) => video.id}
      {...gridWindow}
      removeClippedSubviews={!Platform.isTV}
      onEndReached={more}
      onEndReachedThreshold={0.6}
      ListHeaderComponent={header ? <>{header}</> : undefined}
      ListFooterComponent={footer ? <>{footer}</> : undefined}
      renderItem={({ item }) => <VideoCard video={item} open={open} />}
    />
  );
}

export function Empty({ title }: { title: string }) {
  const palette = usePalette();
  return (
    <View style={{ padding: 32, alignItems: "center", gap: 12 }}>
      <Icon name="youtube" size={32} color={palette.muted} />
      <Text style={[textStyles.label, { color: palette.muted }]}>{title}</Text>
    </View>
  );
}
