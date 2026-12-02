import { memo, useState, type ReactNode } from "react";
import { FlatList, Image, Platform, Pressable, View, useWindowDimensions } from "react-native";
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
import { Button } from "../controls";
import { Icon } from "../Icon";
import { ThemedModal } from "../ThemedModal";
import { Text } from "../ThemedText";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";
import { textStyles } from "../typography";

export type OpenView = (view: YoutubeView) => void;

const tv = Platform.isTV;
export const cardWidth = tv ? 236 : 248;

export function useCardColumns() {
  const { width } = useWindowDimensions();
  const available = width - (tv ? 240 : 32);
  return Math.max(1, Math.floor(available / (cardWidth + 16)));
}

function FocusCard({
  label,
  width,
  action,
  menu,
  children,
}: {
  label: string;
  width: number;
  action: () => void;
  menu?: () => void;
  children: (focused: boolean) => ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityActions={menu ? [{ name: "longpress", label: "More actions" }] : undefined}
      onAccessibilityAction={(event) => {
        if (event.nativeEvent.actionName === "longpress") menu?.();
      }}
      onPress={action}
      onLongPress={menu}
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
  const [menu, setMenu] = useState(false);
  const progress = youtubeProgress(video);
  const watch = () => open({ kind: "watch", video: video.id, list: null, start: null });
  const badge =
    video.live === "live"
      ? "LIVE"
      : video.duration_seconds
        ? youtubeDuration(video.duration_seconds)
        : null;
  return (
    <>
      <FocusCard
        label={`${video.title}, ${video.channel_title}`}
        width={width}
        action={watch}
        menu={() => setMenu(true)}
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
                {video.channel_title}
              </Text>
              <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                {youtubeMeta(video)}
              </Text>
            </View>
          </>
        )}
      </FocusCard>
      {menu && (
        <ThemedModal title={video.title} close={() => setMenu(false)}>
          <Button
            title={progress !== null ? "Resume" : "Play"}
            icon="play"
            action={() => {
              setMenu(false);
              watch();
            }}
          />
          <Button
            title="Go to channel"
            action={() => {
              setMenu(false);
              open({ kind: "channel", channel: video.channel_id, tab: "videos" });
            }}
          />
          {dismiss && (
            <Button
              destructive
              title="Remove from Continue watching"
              icon="close"
              action={() => {
                setMenu(false);
                dismiss(video);
              }}
            />
          )}
        </ThemedModal>
      )}
    </>
  );
});

export function ChannelCard({ channel, open }: { channel: YoutubeChannel; open: OpenView }) {
  const palette = usePalette();
  const size = tv ? 80 : 88;
  const meta = [
    channel.subscriber_count ? youtubeSubscribers(channel.subscriber_count) : null,
    channel.video_count ? youtubeVideoCount(channel.video_count) : null,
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
              {playlist.item_count !== null && playlist.item_count !== undefined && (
                <Text style={[textStyles.small, { color: "#ffffff" }]}>{playlist.item_count}</Text>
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
            {playlist.channel_title && (
              <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                {playlist.channel_title}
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
  const columns = useCardColumns();
  return (
    <FlatList
      key={columns}
      data={videos}
      numColumns={columns}
      keyExtractor={(video) => video.id}
      initialNumToRender={columns * 3}
      windowSize={7}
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
