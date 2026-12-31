import { useCallback } from "react";
import { FlatList, Platform, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import {
  homeRowLabels,
  itemTitle,
  seriesEpisode,
  titleTargetLabels,
  type TitleTarget,
} from "@foxytail/features";
import type { MenuEntry } from "./ActionMenu";
import { themeMetrics } from "@foxytail/design";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { Button } from "./controls";
import { Text } from "./ThemedText";
import { PlayCard, playedShare } from "./PlayCard";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { ProgressBar } from "./ProgressBar";
import { textStyles } from "./typography";
import { FocusRow, type RowAnchor } from "./FocusRow";

function started(item: Item) {
  return (item.position ?? 0) > 0;
}

function Feature({ api, item, play }: { api: Api; item: Item; play: () => void }) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const { series, episode } = seriesEpisode(item);
  const overview = typeof item.metadata.overview === "string" ? item.metadata.overview : "";
  return (
    <View
      accessibilityLabel={series ?? item.title}
      style={{
        minHeight: Platform.isTV ? 220 : 320,
        borderRadius: metrics.panelRadius * 1.35,
        overflow: "hidden",
        backgroundColor: palette.surface,
        borderWidth: 1,
        borderColor: palette.hairline,
        justifyContent: "flex-end",
        padding: Platform.isTV ? 32 : 24,
        marginBottom: metrics.gap * 1.5,
      }}
    >
      <ArtworkImage api={api} artwork={item.artwork!} variant="backdrop" style={artworkFill} />
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundImage: `linear-gradient(90deg, ${palette.shade} 0%, ${palette.scrim} 45%, ${palette.clear} 85%)`,
        }}
      />
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          backgroundImage: `linear-gradient(0deg, ${palette.shade} 0%, ${palette.clear} 60%)`,
        }}
      />
      <View style={{ maxWidth: 560, gap: 10 }}>
        <Text accessibilityRole="header" numberOfLines={2} style={textStyles.display}>
          {series ?? item.title}
        </Text>
        {series && episode !== item.title && (
          <Text style={[textStyles.label, { color: palette.text }]}>{episode}</Text>
        )}
        {overview !== "" && (
          <Text numberOfLines={2} style={{ color: palette.text, opacity: 0.86 }}>
            {overview}
          </Text>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, marginTop: 6 }}>
          <Button
            primary
            icon="play"
            title={started(item) ? "Resume" : "Play next"}
            action={play}
          />
          {started(item) && <ProgressBar value={playedShare(item)} width={140} overlay />}
        </View>
      </View>
    </View>
  );
}

export function ContinueWatching({
  api,
  items,
  leading,
  play,
  open,
  dismiss,
  anchor,
}: {
  api: Api;
  items: Item[];
  leading: boolean;
  play: (item: Item) => void;
  open: (target: TitleTarget) => void;
  dismiss: (item: Item) => void;
  anchor?: RowAnchor;
}) {
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  const actions = useCallback(
    (item: Item): MenuEntry[] => {
      const target = itemTitle(item);
      return [
        ...(target
          ? [
              {
                title: titleTargetLabels[target.type],
                icon: "info" as const,
                action: () => open(target),
              },
            ]
          : []),
        {
          title: "Remove from Continue watching",
          icon: "close",
          destructive: true,
          action: () => dismiss(item),
        },
      ];
    },
    [open, dismiss],
  );
  const featured = leading ? items.find((item) => item.artwork?.backdropFingerprint) : undefined;
  return (
    <>
      {theme.layout.backdrops && featured && (
        <Feature api={api} item={featured} play={() => play(featured)} />
      )}
      <View onLayout={anchor?.onLayout} style={{ marginBottom: metrics.gap }}>
        <Text accessibilityRole="header" style={[textStyles.section, { marginBottom: 12 }]}>
          {homeRowLabels.continue_watching}
        </Text>
        <FocusRow anchor={anchor?.anchor}>
          <FlatList
            removeClippedSubviews={!Platform.isTV}
            horizontal
            data={items}
            keyExtractor={(item) => item.id}
            showsHorizontalScrollIndicator={false}
            style={{ marginHorizontal: -12 }}
            contentContainerStyle={{ paddingVertical: 10, paddingHorizontal: 12 }}
            initialNumToRender={6}
            windowSize={5}
            renderItem={({ item }) => (
              <PlayCard
                api={api}
                item={item}
                playLabel={started(item) ? "Resume" : "Play next"}
                episodePrefix={started(item) ? "" : "Next: "}
                play={play}
                actions={actions}
              />
            )}
          />
        </FocusRow>
      </View>
    </>
  );
}
