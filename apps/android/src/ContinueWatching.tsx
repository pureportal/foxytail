import { memo, useCallback, useEffect, useRef, useState } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import { catalog_dismiss_continue_watching, type Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import { cachedContinueWatching, loadContinueWatching } from "@foxytail/features";
import { themeMetrics } from "@foxytail/design";
import { ArtworkImage, artworkFill } from "./ArtworkImage";
import { Button } from "./controls";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { ArtworkProgress, ProgressBar } from "./ProgressBar";
import { textStyles } from "./typography";
import { FocusRow, type RowAnchor } from "./FocusRow";

function seriesTitle(item: Item) {
  return typeof item.metadata.series_title === "string" ? item.metadata.series_title : null;
}

function episodeTitle(item: Item, series: string | null) {
  return series && item.title.startsWith(`${series} — `)
    ? item.title.slice(series.length + 3)
    : item.title;
}

function progress(item: Item) {
  return Math.min(1, (item.position ?? 0) / (item.duration || 1));
}

const Card = memo(function Card({
  api,
  item,
  play,
  dismiss,
}: {
  api: Api;
  item: Item;
  play: (item: Item) => void;
  dismiss: (item: Item) => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const [menu, setMenu] = useState(false);
  const metrics = themeMetrics(theme);
  const series = seriesTitle(item);
  const started = (item.position ?? 0) > 0;
  const episode = episodeTitle(item, series);
  const width = Platform.isTV ? 188 : 240;
  return (
    <View style={{ width, marginRight: metrics.gap }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${started ? "Resume" : "Play next"} ${series ? `${series}, ` : ""}${item.title}`}
        accessibilityActions={[{ name: "longpress", label: "More actions" }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "longpress") setMenu(true);
        }}
        onPress={() => play(item)}
        onLongPress={() => setMenu(true)}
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
              variant={item.artwork.backdrop_fingerprint ? "backdrop" : "poster"}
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
          {started && <ArtworkProgress value={progress(item)} />}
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
            {started ? episode : `Next: ${episode}`}
          </Text>
        )}
      </Pressable>
      {menu && (
        <ThemedModal title={series ?? item.title} close={() => setMenu(false)}>
          <Button
            title={started ? "Resume" : "Play next"}
            icon="play"
            action={() => {
              setMenu(false);
              play(item);
            }}
          />
          <Button
            destructive
            title="Remove from Continue watching"
            icon="close"
            action={() => {
              setMenu(false);
              dismiss(item);
            }}
          />
        </ThemedModal>
      )}
    </View>
  );
});

function Feature({ api, item, play }: { api: Api; item: Item; play: () => void }) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const series = seriesTitle(item);
  const overview = typeof item.metadata.overview === "string" ? item.metadata.overview : "";
  const started = (item.position ?? 0) > 0;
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
        {series && item.title.startsWith(`${series} — `) && (
          <Text style={[textStyles.label, { color: palette.text }]}>
            {episodeTitle(item, series)}
          </Text>
        )}
        {overview !== "" && (
          <Text numberOfLines={2} style={{ color: palette.text, opacity: 0.86 }}>
            {overview}
          </Text>
        )}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 16, marginTop: 6 }}>
          <Button primary icon="play" title={started ? "Resume" : "Play next"} action={play} />
          {started && <ProgressBar value={progress(item)} width={140} overlay />}
        </View>
      </View>
    </View>
  );
}

export function ContinueWatching({
  api,
  version,
  run,
  play,
  anchor,
}: {
  api: Api;
  version: unknown;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => void;
  anchor?: RowAnchor;
}) {
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  const [items, setItems] = useState<Item[]>(() => cachedContinueWatching(api));
  const generation = useRef(0);
  const reload = useCallback(async () => {
    const requested = ++generation.current;
    const result = await loadContinueWatching(api);
    if (requested === generation.current) setItems(result);
  }, [api]);
  useEffect(() => {
    const timer = setTimeout(() => void run(reload), 150);
    return () => {
      clearTimeout(timer);
      generation.current++;
    };
  }, [reload, version, run]);
  const dismiss = useCallback(
    (item: Item) =>
      void run(async () => {
        generation.current++;
        setItems(items.filter((entry) => entry.id !== item.id));
        try {
          await catalog_dismiss_continue_watching(api, { id: item.id });
        } catch (error) {
          setItems(items);
          throw error;
        }
        await reload();
      }),
    [api, run, items, reload],
  );
  if (items.length === 0) return null;
  const featured = items.find((item) => item.artwork?.backdrop_fingerprint);
  return (
    <>
      {theme.layout.backdrops && featured && (
        <Feature api={api} item={featured} play={() => play(featured)} />
      )}
      <View onLayout={anchor?.onLayout} style={{ marginBottom: metrics.gap }}>
        <Text accessibilityRole="header" style={[textStyles.section, { marginBottom: 12 }]}>
          Continue watching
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
            renderItem={({ item }) => <Card api={api} item={item} play={play} dismiss={dismiss} />}
          />
        </FocusRow>
      </View>
    </>
  );
}
