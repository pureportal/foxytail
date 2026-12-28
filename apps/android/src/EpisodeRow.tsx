import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Item, TelevisionEpisode } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { resolutionLabel } from "@foxytail/features";
import { Button, IconButton } from "./controls";
import { Icon } from "./Icon";
import { DownloadAction } from "./offline/DownloadAction";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

function versionName(item: Item, versions: Item[]) {
  if (item.resolution == null) return item.title;
  const shared = versions.filter((other) => other.resolution === item.resolution).length > 1;
  return shared
    ? `${resolutionLabel(item.resolution)} · ${item.title}`
    : resolutionLabel(item.resolution);
}

export function EpisodeRow({
  episode,
  absolute,
  seasonSelected,
  loading,
  play,
  playFrom,
  watched,
  editSegments,
}: {
  episode: TelevisionEpisode;
  absolute: boolean;
  seasonSelected: boolean;
  loading: boolean;
  play: (item: Item) => void;
  playFrom: (episode: TelevisionEpisode) => void;
  watched: (episode: TelevisionEpisode) => void;
  editSegments?: (item: Item) => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const [focused, setFocused] = useState(false);
  const [version, setVersion] = useState("");
  const [menu, setMenu] = useState(false);
  const item =
    episode.versions.find((entry) => entry.id === version) ??
    episode.versions.find((entry) => entry.available !== false);
  const title = episode.displayTitle ?? episode.title ?? `Episode ${episode.displayNumber}`;
  const season =
    absolute || episode.displaySeason == null
      ? null
      : episode.displaySeason === 0
        ? "Special"
        : `Season ${episode.displaySeason}`;
  const duration = Number(item?.metadata.duration ?? item?.duration);
  const minutes =
    Number.isFinite(duration) && duration > 0 ? Math.max(1, Math.round(duration / 60)) : null;
  const position = item?.position ?? 0;
  const resume = !episode.watched && position > 0;
  const playable = !loading && episode.available && item?.available !== false && Boolean(item);
  const start = () => {
    if (!item) return;
    if (version) play(item);
    else playFrom(episode);
  };
  const meta = [
    season && !seasonSelected ? season : null,
    minutes ? `${minutes} min` : null,
    episode.airDate ?? null,
    episode.available ? null : "Unavailable",
    resume ? "Resume" : null,
  ].filter(Boolean);
  return (
    <View
      style={{
        marginVertical: 4,
        borderRadius: metrics.panelRadius,
        borderWidth: 1,
        borderColor: palette.hairline,
        backgroundColor: palette.surface,
        opacity: episode.watched ? 0.72 : 1,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingRight: 8 }}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${resume ? "Resume" : "Play"} ${season ? `${season}, ` : ""}episode ${episode.displayNumber}${episode.title || episode.displayTitle ? `, ${title}` : ""}`}
          accessibilityState={{ disabled: !playable }}
          accessibilityActions={[{ name: "longpress", label: "More actions" }]}
          onAccessibilityAction={(event) => {
            if (event.nativeEvent.actionName === "longpress") setMenu(true);
          }}
          disabled={!playable}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onPress={start}
          onLongPress={() => setMenu(true)}
          style={({ pressed }) => ({
            flex: 1,
            flexDirection: "row",
            alignItems: "center",
            gap: 16,
            padding: 14,
            borderRadius: metrics.panelRadius,
            backgroundColor: focused ? palette.surfaceHover : undefined,
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: focused ? 2 : 0,
            transform: [{ scale: pressed ? 0.99 : 1 }],
          })}
        >
          <Text style={[textStyles.section, { color: palette.muted, minWidth: 34 }]}>
            {String(episode.displayNumber).padStart(2, "0")}
          </Text>
          <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
            <Text numberOfLines={1} style={[textStyles.label, { color: palette.text }]}>
              {title}
            </Text>
            {meta.length > 0 && (
              <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                {meta.join("  ·  ")}
              </Text>
            )}
            {resume && duration > 0 && (
              <View style={{ height: 3, borderRadius: 2, backgroundColor: palette.hairlineStrong }}>
                <View
                  style={{
                    width: `${Math.min(100, (position / duration) * 100)}%`,
                    height: "100%",
                    borderRadius: 2,
                    backgroundColor: palette.accent,
                  }}
                />
              </View>
            )}
          </View>
          <Icon name="play" size={18} color={focused ? palette.accent : palette.muted} />
        </Pressable>
        {item && playable && !item.protected && (
          <DownloadAction items={[item.id]} title={title} compact />
        )}
        <IconButton
          icon="check"
          label={episode.watched ? "Mark unwatched" : "Mark watched"}
          active={episode.watched}
          disabled={loading || !episode.versions.length}
          action={() => watched(episode)}
        />
      </View>
      {episode.versions.length > 1 && (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            paddingHorizontal: 10,
            paddingBottom: 8,
          }}
        >
          {episode.versions.map((entry) => (
            <Button
              key={entry.id}
              title={versionName(entry, episode.versions)}
              selected={entry.id === item?.id}
              disabled={loading || entry.available === false}
              action={() => setVersion(entry.id)}
            />
          ))}
        </View>
      )}
      {menu && (
        <ThemedModal title={title} close={() => setMenu(false)}>
          <Button
            title={resume ? "Resume" : "Play"}
            icon="play"
            disabled={!playable}
            action={() => {
              setMenu(false);
              start();
            }}
          />
          <Button
            title={episode.watched ? "Mark unwatched" : "Mark watched"}
            icon="check"
            disabled={loading || !episode.versions.length}
            action={() => {
              setMenu(false);
              watched(episode);
            }}
          />
          {editSegments && item && (
            <Button
              title="Intro and credits"
              icon="skipForward"
              disabled={loading}
              action={() => {
                setMenu(false);
                editSegments(item);
              }}
            />
          )}
        </ThemedModal>
      )}
    </View>
  );
}
