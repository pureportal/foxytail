import { useEffect, useState, type ReactNode } from "react";
import { AppState, Platform, Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import type { Item } from "@foxytail/contracts";
import { catalog_item, type Api } from "@foxytail/sdk";
import { trackDuration } from "@foxytail/features";
import { IconButton } from "./controls";
import { musicPlaybackSnapshot, type MusicSnapshot, type VideoSnapshot } from "./playbackSnapshot";
import { usePalette } from "./palette";
import Media from "./specs/NativeMedia";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

const MUSIC_POLL_MS = 1000;

function useMusicPlayback() {
  const [music, setMusic] = useState<MusicSnapshot | null>(null);
  const [refresh, setRefresh] = useState<() => void>(() => () => {});
  useEffect(() => {
    let disposed = false;
    let polling = false;
    const refresh = () => {
      if (polling || AppState.currentState !== "active") return;
      polling = true;
      void Media.musicPlaybackSnapshot()
        .then((text) => {
          if (!disposed) setMusic(musicPlaybackSnapshot(text));
        })
        .catch(() => {
          if (!disposed) setMusic(null);
        })
        .finally(() => {
          polling = false;
        });
    };
    refresh();
    setRefresh(() => refresh);
    const timer = setInterval(refresh, MUSIC_POLL_MS);
    const subscription = AppState.addEventListener("change", refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      subscription.remove();
    };
  }, []);
  return { music, refresh, forget: () => setMusic(null) };
}

function useTrack(api: Api, id: string | null) {
  const [track, setTrack] = useState<Item | null>(null);
  useEffect(() => {
    setTrack(null);
    if (!id) return;
    let active = true;
    catalog_item(api, { id })
      .then((item) => {
        if (active) setTrack(item);
      })
      .catch(() => {
        if (active) setTrack(null);
      });
    return () => {
      active = false;
    };
  }, [api, id]);
  return track;
}

function Progress({ position, duration }: { position: number; duration: number | null }) {
  const palette = usePalette();
  const value = duration ? Math.min(1, Math.max(0, position / duration)) : 0;
  return (
    <View style={{ height: 3, backgroundColor: palette.hairline }}>
      <View style={{ width: `${value * 100}%`, height: "100%", backgroundColor: palette.accent }} />
    </View>
  );
}

function Bar({
  title,
  detail,
  open,
  openLabel,
  children,
  position,
  duration,
}: {
  title: string;
  detail: string;
  open: () => void;
  openLabel: string;
  children: ReactNode;
  position: number;
  duration: number | null;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const [focused, setFocused] = useState(false);
  return (
    <View
      accessibilityLabel="Now playing"
      style={{
        overflow: "hidden",
        borderRadius: metrics.panelRadius,
        borderWidth: 1,
        borderColor: palette.hairlineStrong,
        backgroundColor: palette.surface,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 4,
          paddingHorizontal: Platform.isTV ? 12 : 8,
          paddingVertical: Platform.isTV ? 8 : 4,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={openLabel}
          onPress={open}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={({ pressed }) => ({
            flex: 1,
            minWidth: 0,
            minHeight: 44,
            justifyContent: "center",
            paddingHorizontal: 8,
            borderRadius: metrics.radius,
            backgroundColor: focused || pressed ? palette.surfaceHover : "transparent",
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: focused ? 2 : 0,
          })}
        >
          <Text numberOfLines={1} style={[textStyles.label, { color: palette.text }]}>
            {title}
          </Text>
          {!!detail && (
            <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
              {detail}
            </Text>
          )}
        </Pressable>
        {children}
      </View>
      <Progress position={position} duration={duration} />
    </View>
  );
}

export function NowPlaying({
  api,
  video,
  run,
  openMusic,
}: {
  api: Api;
  video: VideoSnapshot | null;
  run: (work: () => Promise<void>) => Promise<void>;
  openMusic: () => void;
}) {
  const { music, refresh, forget } = useMusicPlayback();
  const track = useTrack(api, music?.source.item_id ?? null);
  if (video) {
    const { playback } = video;
    const time = [trackDuration(playback.position), trackDuration(playback.duration)]
      .filter(Boolean)
      .join(" / ");
    return (
      <Bar
        title={playback.playing ? "Video playing" : "Video paused"}
        detail={time}
        open={() => void run(() => Media.showVideo(video.id))}
        openLabel="Open player"
        position={playback.position}
        duration={playback.duration}
      >
        <IconButton
          icon="play"
          label="Open player"
          action={() => void run(() => Media.showVideo(video.id))}
        />
        <IconButton
          icon="close"
          label="Stop video"
          action={() => void run(() => Media.stopPlayback(video.id))}
        />
      </Bar>
    );
  }
  if (!music) return null;
  const { playback } = music;
  const control = (command: "toggle" | "next" | "previous") =>
    void run(async () => {
      await Media.controlMusic(music.id, command);
      refresh();
    });
  const artist = typeof track?.metadata.artist === "string" ? track.metadata.artist : "";
  const album = typeof track?.metadata.album === "string" ? track.metadata.album : "";
  return (
    <Bar
      title={track?.title ?? "Music"}
      detail={[artist, album].filter(Boolean).join(" · ")}
      open={openMusic}
      openLabel={`Open queue${track ? ` for ${track.title}` : ""}`}
      position={playback.position}
      duration={playback.duration}
    >
      <IconButton icon="skipBack" label="Previous track" action={() => control("previous")} />
      <IconButton
        icon={playback.playing ? "pause" : "play"}
        label={playback.playing ? "Pause" : "Play"}
        active
        action={() => control("toggle")}
      />
      <IconButton icon="skipForward" label="Next track" action={() => control("next")} />
      <IconButton
        icon="close"
        label="Stop music"
        action={() =>
          void run(async () => {
            await Media.stopPlayback(music.id);
            forget();
          })
        }
      />
    </Bar>
  );
}
