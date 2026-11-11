import { useState } from "react";
import { Platform, Pressable, View, type DimensionValue } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { DiscoverItem } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import {
  discoverItemMeta,
  discoverItemState,
  isProviderDiscoverKind,
  type DiscoverKind,
} from "@foxytail/features";
import { artworkFill } from "./ArtworkImage";
import { DiscoverImage } from "./DiscoverImage";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";

const stateLabels = {
  owned: "In library",
  attention: "Needs attention",
  requested: "Requested",
} as const;

export function useRailCardWidth(shape: "poster" | "square" = "poster") {
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  const poster = Platform.isTV ? metrics.posterWidth * 0.74 : metrics.posterWidth * 0.8;
  return (shape === "square" ? poster * 1.15 : poster) + metrics.gap;
}

export function DiscoverCardPlaceholder({
  kind,
  width,
}: {
  kind: DiscoverKind;
  width: DimensionValue;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const block = { backgroundColor: palette.surface, borderColor: palette.hairline };
  return (
    <View style={{ width, padding: metrics.gap / 2 }}>
      <View
        style={[
          block,
          {
            aspectRatio: kind === "music" ? 1 : 2 / 3,
            borderRadius: metrics.radius,
            borderWidth: 1,
          },
        ]}
      />
      <View style={[block, { height: 12, width: "72%", marginTop: 12, borderRadius: 6 }]} />
      <View style={[block, { height: 10, width: "46%", marginTop: 6, borderRadius: 5 }]} />
    </View>
  );
}

export function DiscoverCard({
  api,
  kind,
  item,
  width,
  open,
}: {
  api: Api;
  kind: DiscoverKind;
  item: DiscoverItem;
  width: DimensionValue;
  open: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const [focused, setFocused] = useState(false);
  const state = discoverItemState(item);
  const provider = isProviderDiscoverKind(kind);
  const rating = item.rating ? item.rating.toFixed(1) : null;
  return (
    <View style={{ width, padding: metrics.gap / 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          item.title,
          provider ? item.creators[0] : (item.year ?? "TBA"),
          !provider && rating && `rated ${rating} of 10`,
          state && stateLabels[state],
        ]
          .filter(Boolean)
          .join(", ")}
        onPress={open}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        style={({ pressed }) => ({ transform: [{ scale: focused ? 1.04 : pressed ? 0.98 : 1 }] })}
      >
        <View
          style={{
            aspectRatio: kind === "music" ? 1 : 2 / 3,
            borderRadius: metrics.radius,
            backgroundColor: palette.surface,
            borderWidth: 1,
            borderColor: palette.hairline,
            overflow: "hidden",
            alignItems: "center",
            justifyContent: "center",
            boxShadow: focused
              ? `0 18px 36px -14px #000000cc, 0 0 0 2px ${palette.accent}`
              : "0 10px 24px -12px #0000008c",
          }}
        >
          <Icon
            name={
              kind === "books"
                ? "book"
                : kind === "music"
                  ? "music"
                  : item.entity === "movie"
                    ? "movies"
                    : "series"
            }
            size={28}
            color={palette.muted}
          />
          <DiscoverImage api={api} file={item.poster} size="w342" style={artworkFill} />
          {state && (
            <View
              style={{
                position: "absolute",
                top: 8,
                left: 8,
                flexDirection: "row",
                alignItems: "center",
                gap: 4,
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 999,
                backgroundColor: state === "owned" ? palette.accent : palette.shade,
              }}
            >
              {state === "owned" && <Icon name="check" size={12} color={palette.onAccent} />}
              <Text
                style={[
                  textStyles.small,
                  {
                    fontSize: 11,
                    lineHeight: 14,
                    fontWeight: "600",
                    color: state === "owned" ? palette.onAccent : palette.text,
                  },
                ]}
              >
                {stateLabels[state]}
              </Text>
            </View>
          )}
        </View>
        <Text
          numberOfLines={1}
          style={[
            textStyles.label,
            { marginTop: 10, color: focused ? palette.accent : palette.text },
          ]}
        >
          {item.title}
        </Text>
        <Text numberOfLines={1} style={[textStyles.small, { color: palette.muted }]}>
          {discoverItemMeta(item, kind)}
        </Text>
      </Pressable>
    </View>
  );
}
