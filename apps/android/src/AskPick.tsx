import { useState } from "react";
import { Pressable, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import { themeMetrics } from "@foxytail/design";
import {
  recommendationActionLabels,
  recommendationCreator,
  recommendationPlayable,
  recommendationPoster,
  recommendationTracks,
  recommendationWatched,
  saveRecommendationPlaylist,
  type RecommendationAction,
  type RecommendationAnswer,
  type RecommendedTitle,
} from "@foxytail/features";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { Button, IconButton, useStyles } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const placeholders = { movie: "movies", series: "series", book: "book", song: "music" } as const;

function Artwork({
  api,
  pick,
  width,
  height,
}: {
  api: Api;
  pick: RecommendedTitle;
  width: number;
  height: number;
}) {
  const palette = usePalette();
  const { theme } = useTheme();
  const artwork = recommendationPoster(pick);
  return (
    <View
      style={{
        width,
        height,
        borderRadius: themeMetrics(theme).radius,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
        backgroundColor: palette.raised,
      }}
    >
      <Icon name={placeholders[pick.kind]} size={20} color={palette.muted} />
      {artwork ? (
        <ArtworkImage api={api} artwork={artwork} style={artworkFill} />
      ) : pick.discover?.poster ? (
        <DiscoverImage api={api} file={pick.discover.poster} size="w342" style={artworkFill} />
      ) : null}
    </View>
  );
}

const actionIcons = { play: "play", open: "book", request: "plus" } as const;

export function AskPick({
  api,
  pick,
  action,
  onAction,
  onOpen,
}: {
  api: Api;
  pick: RecommendedTitle;
  action: RecommendationAction;
  onAction: () => void;
  onOpen: (() => void) | null;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const creator = recommendationCreator(pick);
  const label = recommendationActionLabels[action];
  const [focused, setFocused] = useState(false);
  return (
    <View style={[styles.item, { flexDirection: "row", gap: 12 }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${pick.title}`}
        disabled={!onOpen}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={onOpen ?? undefined}
        style={({ pressed }) => [
          { alignSelf: "flex-start", borderRadius: 8 },
          focused && styles.focused,
          pressed && styles.pressed,
        ]}
      >
        <Artwork api={api} pick={pick} width={80} height={pick.kind === "song" ? 80 : 120} />
      </Pressable>
      <View style={{ flex: 1, minWidth: 0, gap: 6 }}>
        <Text style={textStyles.label}>
          {pick.title}
          {pick.year ? <Text style={{ color: palette.muted }}> {pick.year}</Text> : null}
        </Text>
        {creator ? <Text style={textStyles.small}>{creator}</Text> : null}
        <Text style={[textStyles.small, { color: palette.muted }]}>{pick.reason}</Text>
        <View style={[styles.row, { gap: 8 }]}>
          {action === "play" || action === "open" || action === "request" ? (
            <Button
              primary={action !== "request"}
              icon={actionIcons[action]}
              title={label}
              label={`${label} ${pick.title}`}
              disabled={action === "play" && !recommendationPlayable(pick)}
              action={onAction}
            />
          ) : (
            <Text style={styles.muted}>{label}</Text>
          )}
          {recommendationWatched(pick) && <Icon name="check" size={20} color={palette.accent} />}
        </View>
      </View>
    </View>
  );
}

export function AskPlaylist({
  api,
  name,
  answer,
  run,
  play,
}: {
  api: Api;
  name: string;
  answer: RecommendationAnswer;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (items: string[], position: number) => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const [saved, setSaved] = useState(false);
  const tracks = recommendationTracks(answer);
  return (
    <View style={{ gap: 8 }}>
      <View style={[styles.row, { gap: 8 }]}>
        <Button primary icon="play" title="Play all" action={() => play(tracks, 0)} />
        <Button
          icon={saved ? "check" : "plus"}
          title={saved ? "Saved" : "Save playlist"}
          disabled={saved}
          action={() =>
            void run(async () => {
              await saveRecommendationPlaylist(api, name, tracks);
              setSaved(true);
            })
          }
        />
      </View>
      <View style={[styles.item, { gap: 10 }]}>
        {answer.picks.map((pick, index) => (
          <View key={tracks[index]} style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Text
              style={[textStyles.small, { width: 22, color: palette.muted, textAlign: "center" }]}
            >
              {index + 1}
            </Text>
            <Artwork api={api} pick={pick} width={48} height={48} />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={textStyles.label}>
                {pick.title}
              </Text>
              <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
                {recommendationCreator(pick)}
              </Text>
            </View>
            <IconButton
              icon="play"
              label={`Play ${pick.title}`}
              action={() => play(tracks, index)}
            />
          </View>
        ))}
      </View>
    </View>
  );
}
