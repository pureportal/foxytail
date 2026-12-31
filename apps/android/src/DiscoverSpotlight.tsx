import { useEffect, useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { DiscoverItem } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { discoverItemMeta, type DiscoverKind, type DiscoverTarget } from "@foxytail/features";
import { useActionMenu } from "./ActionMenu";
import { artworkFill } from "./ArtworkImage";
import { Button, IconButton } from "./controls";
import { useDiscover } from "./discover/DiscoverProvider";
import { DiscoverImage } from "./DiscoverImage";
import { HeroBackdrop, HeroOverview, heroTextShadow } from "./MediaPoster";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const slideLimit = 5;
const autoplayDelay = 8000;

function spotlightItems(items: readonly DiscoverItem[]) {
  const backdrops = items.filter((item) => item.backdrop);
  return (backdrops.length ? backdrops : items.filter((item) => item.poster)).slice(0, slideLimit);
}

function useSpotlightFrame() {
  const { width, fontScale } = useWindowDimensions();
  const wide = Platform.isTV || width >= 600;
  return { wide, height: (Platform.isTV ? 310 : wide ? 340 : 392) * Math.max(1, fontScale) };
}

export function SpotlightPlaceholder() {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const { height } = useSpotlightFrame();
  return (
    <View
      style={{
        height,
        marginVertical: metrics.gap / 2,
        borderRadius: metrics.panelRadius,
        borderWidth: 1,
        borderColor: palette.hairline,
        backgroundColor: palette.surface,
      }}
    />
  );
}

function SpotlightSlide({
  api,
  kind,
  item,
  width,
  children,
}: {
  api: Api;
  kind: DiscoverKind;
  item: DiscoverItem;
  width?: number;
  children: ReactNode;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const { wide, height } = useSpotlightFrame();
  const backdrop = theme.layout.backdrops ? item.backdrop : null;
  const meta = [item.inLibrary ? "In library" : null, discoverItemMeta(item, kind)]
    .filter(Boolean)
    .join("  ·  ");
  return (
    <View
      style={{
        width,
        height,
        flexDirection: wide ? "row" : "column",
        alignItems: wide ? "flex-end" : "stretch",
        justifyContent: wide ? "flex-start" : "flex-end",
        gap: wide ? 20 : 14,
        padding: Platform.isTV ? 20 : metrics.padding,
        overflow: "hidden",
        borderRadius: metrics.panelRadius,
        borderWidth: 1,
        borderColor: palette.hairline,
        backgroundColor: palette.surface,
      }}
    >
      {backdrop && (
        <HeroBackdrop>
          <DiscoverImage api={api} file={backdrop} size="w1280" style={artworkFill} />
        </HeroBackdrop>
      )}
      {item.poster && (wide || !backdrop) && (
        <View
          style={[
            wide
              ? { height: Platform.isTV ? 174 : 210 }
              : { flex: 1, maxHeight: 190, alignSelf: "flex-start" },
            {
              aspectRatio: kind === "music" ? 1 : 2 / 3,
              overflow: "hidden",
              borderRadius: metrics.radius,
              borderWidth: 1,
              borderColor: palette.hairlineStrong,
              backgroundColor: palette.raised,
            },
          ]}
        >
          <DiscoverImage api={api} file={item.poster} size="w342" style={artworkFill} />
        </View>
      )}
      <View style={[{ gap: 10 }, wide && { flex: 1, minWidth: 0 }]}>
        <Text
          accessibilityRole="header"
          numberOfLines={2}
          style={[textStyles.display, heroTextShadow(palette)]}
        >
          {item.title}
        </Text>
        {meta !== "" && (
          <Text
            numberOfLines={1}
            style={[textStyles.label, { color: palette.text }, heroTextShadow(palette)]}
          >
            {meta}
          </Text>
        )}
        {item.overview ? <HeroOverview text={item.overview} lines={3} /> : null}
        {children}
      </View>
    </View>
  );
}

function SpotlightDots({ count, index }: { count: number; index: number }) {
  const palette = usePalette();
  return (
    <View
      accessible
      accessibilityLabel={`${index + 1} of ${count}`}
      style={{ flexDirection: "row", gap: 6 }}
    >
      {Array.from({ length: count }, (_, dot) => (
        <View
          key={dot}
          style={{
            width: 8,
            height: 8,
            borderRadius: 4,
            backgroundColor: dot === index ? palette.accent : palette.hairlineStrong,
          }}
        />
      ))}
    </View>
  );
}

function SwipeSlide({ api, target, width }: { api: Api; target: DiscoverTarget; width: number }) {
  const { openDiscovered, actions } = useDiscover();
  const { pressProps, menu } = useActionMenu(target.item.title, () => actions(target));
  const open = () => openDiscovered(target);
  return (
    <Pressable accessible={false} {...pressProps} onPress={open}>
      <SpotlightSlide api={api} kind={target.kind} item={target.item} width={width}>
        <View style={{ flexDirection: "row", marginLeft: -4 }}>
          <Button primary icon="info" title="Details" action={open} />
        </View>
      </SpotlightSlide>
      {menu}
    </Pressable>
  );
}

function SwipeSpotlight({ api, slides }: { api: Api; slides: DiscoverTarget[] }) {
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  const { height } = useSpotlightFrame();
  const strip = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(0);
  const [held, setHeld] = useState(false);
  const count = slides.length;
  useEffect(() => {
    if (held || count < 2) return;
    const timer = setTimeout(
      () => strip.current?.scrollTo({ x: ((index + 1) % count) * width, animated: true }),
      autoplayDelay,
    );
    return () => clearTimeout(timer);
  }, [held, count, index, width]);
  return (
    <View
      style={{ height, marginVertical: metrics.gap / 2 }}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
    >
      <ScrollView
        ref={strip}
        horizontal
        pagingEnabled
        nestedScrollEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={32}
        onScroll={({ nativeEvent }) => {
          if (width) setIndex(Math.round(nativeEvent.contentOffset.x / width));
        }}
        onContentSizeChange={() => strip.current?.scrollTo({ x: index * width, animated: false })}
        onScrollBeginDrag={() => setHeld(true)}
        onScrollEndDrag={() => setHeld(false)}
      >
        {width > 0 &&
          slides.map((target) => (
            <SwipeSlide
              key={`${target.item.entity}:${target.item.id}`}
              api={api}
              target={target}
              width={width}
            />
          ))}
      </ScrollView>
      {count > 1 && (
        <View
          pointerEvents="none"
          style={{ position: "absolute", right: metrics.padding, bottom: metrics.padding + 22 }}
        >
          <SpotlightDots count={count} index={index} />
        </View>
      )}
    </View>
  );
}

function RemoteSpotlight({ api, slides }: { api: Api; slides: DiscoverTarget[] }) {
  const { theme } = useTheme();
  const { openDiscovered } = useDiscover();
  const [position, setPosition] = useState(0);
  const [focused, setFocused] = useState(false);
  const count = slides.length;
  const index = position % count;
  useEffect(() => {
    if (focused || count < 2) return;
    const timer = setTimeout(() => setPosition((value) => (value + 1) % count), autoplayDelay);
    return () => clearTimeout(timer);
  }, [focused, count, position]);
  const target = slides[index]!;
  const step = (direction: number) => setPosition((index + direction + count) % count);
  return (
    <View style={{ marginVertical: themeMetrics(theme).gap / 2 }}>
      <SpotlightSlide api={api} kind={target.kind} item={target.item}>
        <View
          style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        >
          <Button primary icon="info" title="Details" action={() => openDiscovered(target)} />
          {count > 1 && (
            <>
              <IconButton icon="chevronLeft" label="Previous" action={() => step(-1)} />
              <IconButton icon="chevronRight" label="Next" action={() => step(1)} />
              <SpotlightDots count={count} index={index} />
            </>
          )}
        </View>
      </SpotlightSlide>
    </View>
  );
}

export function DiscoverSpotlight({
  api,
  kind,
  items,
  target,
}: {
  api: Api;
  kind: DiscoverKind;
  items: readonly DiscoverItem[];
  target: (item: DiscoverItem) => DiscoverTarget;
}) {
  const slides = spotlightItems(items).map(target);
  if (!slides.length) return null;
  const Spotlight = Platform.isTV ? RemoteSpotlight : SwipeSpotlight;
  return <Spotlight key={kind} api={api} slides={slides} />;
}
