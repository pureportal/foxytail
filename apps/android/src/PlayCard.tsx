import { memo, useState } from "react";
import { Platform, Pressable, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { seriesEpisode } from "@foxytail/features";
import { themeMetrics } from "@foxytail/design";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { useActionMenu, type MenuEntry } from "./ActionMenu";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { ArtworkProgress } from "./ProgressBar";
import { textStyles } from "./typography";

export function playedShare(item: Item) {
  return Math.min(1, (item.position ?? 0) / (item.duration || 1));
}

export const PlayCard = memo(function PlayCard({
  api,
  item,
  playLabel,
  episodePrefix = "",
  play,
  actions,
}: {
  api: Api;
  item: Item;
  playLabel: string;
  episodePrefix?: string;
  play: (item: Item) => void;
  actions?: (item: Item) => MenuEntry[];
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const metrics = themeMetrics(theme);
  const { series, episode } = seriesEpisode(item);
  const { pressProps, menu } = useActionMenu(series ?? item.title, () => [
    { title: playLabel, icon: "play", action: () => play(item) },
    ...(actions?.(item) ?? []),
  ]);
  const progress = playedShare(item);
  const width = Platform.isTV ? 188 : 240;
  return (
    <View style={{ width, marginRight: metrics.gap }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${playLabel} ${series ? `${series}, ` : ""}${item.title}`}
        {...pressProps}
        onPress={() => play(item)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({
          transform: [{ scale: focused ? 1.04 : pressed ? 0.98 : 1 }],
        })}
      >
        <View
          style={{
            aspectRatio: 16 / 9,
            borderRadius: metrics.radius,
            overflow: "hidden",
            backgroundColor: palette.surface,
            borderWidth: 1,
            borderColor: palette.hairline,
            justifyContent: "flex-end",
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: focused ? 2 : 0,
            outlineOffset: 3,
          }}
        >
          {!focused && (
            <View style={[artworkFill, { alignItems: "center", justifyContent: "center" }]}>
              <Icon name={series ? "series" : "movies"} size={24} color={palette.muted} />
            </View>
          )}
          {item.artwork && (
            <ArtworkImage
              api={api}
              artwork={item.artwork}
              variant={item.artwork.backdropFingerprint ? "backdrop" : "poster"}
              style={artworkFill}
            />
          )}
          {focused && (
            <View
              style={{
                position: "absolute",
                top: "50%",
                left: "50%",
                width: 52,
                height: 52,
                marginTop: -26,
                marginLeft: -26,
                borderRadius: 26,
                borderWidth: 1,
                borderColor: "rgba(255,255,255,0.25)",
                backgroundColor: "rgba(255,255,255,0.16)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Icon name="play" size={20} color="#ffffff" />
            </View>
          )}
          {progress > 0 && <ArtworkProgress value={progress} />}
        </View>
        <Text
          numberOfLines={1}
          style={[
            textStyles.label,
            { marginTop: 10, color: focused ? palette.accent : palette.text },
          ]}
        >
          {series ?? item.title}
        </Text>
        {series && (
          <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
            {`${episodePrefix}${episode}`}
          </Text>
        )}
      </Pressable>
      {menu}
    </View>
  );
});
