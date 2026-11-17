import { useEffect, useState } from "react";
import { View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { DiscoverItem } from "@foxytail/contracts";
import { discoverItemMeta, type DiscoverKind } from "@foxytail/features";
import { artworkFill } from "./ArtworkImage";
import { Button, IconButton } from "./controls";
import { DiscoverImage } from "./DiscoverImage";
import { Hero, HeroOverview } from "./MediaPoster";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";

const slideLimit = 5;
const autoplayDelay = 8000;

function spotlightItems(items: readonly DiscoverItem[]) {
  const backdrops = items.filter((item) => item.backdrop);
  return (backdrops.length ? backdrops : items.filter((item) => item.poster)).slice(0, slideLimit);
}

export function DiscoverSpotlight({
  api,
  kind,
  items,
  open,
}: {
  api: Api;
  kind: DiscoverKind;
  items: readonly DiscoverItem[];
  open: (item: DiscoverItem) => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const slides = spotlightItems(items);
  const count = slides.length;
  const [position, setPosition] = useState(0);
  const [focused, setFocused] = useState(false);
  const index = count ? position % count : 0;
  useEffect(() => {
    if (focused || count < 2) return;
    const timer = setTimeout(() => setPosition((value) => (value + 1) % count), autoplayDelay);
    return () => clearTimeout(timer);
  }, [focused, count, position]);
  const item = slides[index];
  if (!item) return null;
  const step = (direction: number) => setPosition((index + direction + count) % count);
  const meta = [item.in_library ? "In library" : null, discoverItemMeta(item, kind)]
    .filter(Boolean)
    .join("  ·  ");
  return (
    <Hero
      title={item.title}
      meta={meta || undefined}
      shape={kind === "music" ? "square" : "poster"}
      poster={
        item.poster ? (
          <DiscoverImage api={api} file={item.poster} size="w342" style={artworkFill} />
        ) : undefined
      }
      backdrop={
        theme.layout.backdrops && item.backdrop ? (
          <DiscoverImage api={api} file={item.backdrop} size="w1280" style={artworkFill} />
        ) : undefined
      }
    >
      {item.overview ? <HeroOverview text={item.overview} /> : null}
      <View
        style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      >
        <Button primary icon="info" title="Details" action={() => open(item)} />
        {count > 1 && (
          <>
            <View style={{ transform: [{ scaleX: -1 }] }}>
              <IconButton icon="chevronRight" label="Previous" action={() => step(-1)} />
            </View>
            <IconButton icon="chevronRight" label="Next" action={() => step(1)} />
            <View
              accessibilityLabel={`${index + 1} of ${count}`}
              style={{ flexDirection: "row", gap: 5, marginLeft: 6 }}
            >
              {slides.map((slide, dot) => (
                <View
                  key={`${slide.id}:${dot === index}`}
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 4,
                    backgroundColor: dot === index ? palette.accent : palette.hairlineStrong,
                  }}
                />
              ))}
            </View>
          </>
        )}
      </View>
    </Hero>
  );
}
