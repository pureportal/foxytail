import { useState } from "react";
import { Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import type { DiscoverSeason } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { seasonChoices, type SeasonChoice } from "@foxytail/features";
import { useStyles } from "../controls";
import { Icon } from "../Icon";
import { Text } from "../ThemedText";
import { useTheme } from "../ThemeProvider";
import { usePalette } from "../palette";

const tileWidth = Platform.isTV ? 124 : 148;
const tileGap = 8;
const edgeFade = 24;

function SeasonTile({
  choice: { name, year, episodes, chosen },
  disabled,
  action,
}: {
  choice: SeasonChoice;
  disabled: boolean;
  action: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const metrics = themeMetrics(useTheme().theme);
  const { fontScale } = useWindowDimensions();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityLabel={[name, year, episodes].filter(Boolean).join(", ")}
      accessibilityState={{ checked: chosen, disabled: Platform.isTV ? undefined : disabled }}
      disabled={!Platform.isTV && disabled}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => {
        if (!disabled) action();
      }}
      style={({ pressed }) => [
        {
          width: tileWidth * Math.max(1, fontScale * metrics.fontScale),
          justifyContent: "space-between",
          gap: 2,
          paddingHorizontal: Platform.isTV ? 10 : 12,
          paddingVertical: Platform.isTV ? 6 : 9,
          borderWidth: 1,
          borderRadius: metrics.radius,
          borderColor: palette.hairlineStrong,
          backgroundColor: palette.glass,
        },
        focused && styles.focused,
        chosen && styles.selected,
        pressed && styles.pressed,
        disabled && !chosen && styles.disabled,
      ]}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <Text numberOfLines={2} style={[styles.label, { flex: 1 }]}>
          {name}
        </Text>
        <Text style={styles.muted}>{year}</Text>
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={styles.muted}>{episodes}</Text>
        <View style={{ opacity: chosen ? 1 : 0 }}>
          <Icon name="check" size={Platform.isTV ? 13 : 16} color={palette.accent} />
        </View>
      </View>
    </Pressable>
  );
}

export function SeasonChoices({
  seasons,
  chosen,
  disabled,
  onAll,
  onToggle,
}: {
  seasons: readonly DiscoverSeason[];
  chosen: readonly number[];
  disabled: boolean;
  onAll: () => void;
  onToggle: (season: number) => void;
}) {
  const { width } = useWindowDimensions();
  const tiles = seasonChoices(seasons, chosen).map((choice) => (
    <SeasonTile
      key={choice.season ?? "all"}
      choice={choice}
      disabled={disabled}
      action={() => (choice.season === null ? onAll() : onToggle(choice.season))}
    />
  ));
  if (!Platform.isTV && width >= 600)
    return (
      <View
        accessibilityLabel="Seasons"
        style={{ flexDirection: "row", flexWrap: "wrap", gap: tileGap }}
      >
        {tiles}
      </View>
    );
  return (
    <ScrollView
      horizontal
      accessibilityLabel="Seasons"
      fadingEdgeLength={edgeFade}
      showsHorizontalScrollIndicator={false}
      style={{ flexGrow: 0, marginHorizontal: -edgeFade }}
      contentContainerStyle={{
        gap: tileGap,
        paddingVertical: 4,
        paddingHorizontal: edgeFade,
      }}
    >
      {tiles}
    </ScrollView>
  );
}
