import { useState } from "react";
import { Platform, Pressable, View, type DimensionValue } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { DiscoverItem } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { discoverItemState } from "@foxytail/features";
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

export function useRailCardWidth() {
  const { theme } = useTheme();
  const metrics = themeMetrics(theme);
  return (Platform.isTV ? metrics.posterWidth * 0.74 : metrics.posterWidth * 0.8) + metrics.gap;
}

export function DiscoverCard({
  api,
  item,
  width,
  open,
}: {
  api: Api;
  item: DiscoverItem;
  width: DimensionValue;
  open: () => void;
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const metrics = themeMetrics(theme);
  const [focused, setFocused] = useState(false);
  const state = discoverItemState(item);
  const rating = item.rating ? item.rating.toFixed(1) : null;
  return (
    <View style={{ width, padding: metrics.gap / 2 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={[
          item.title,
          item.year ?? "TBA",
          rating && `rated ${rating} of 10`,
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
            aspectRatio: 2 / 3,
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
            name={item.entity === "movie" ? "movies" : "series"}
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
          {[item.year ?? "TBA", rating && `★ ${rating}`].filter(Boolean).join(" · ")}
        </Text>
      </Pressable>
    </View>
  );
}
