import { FlatList, Platform, View } from "react-native";
import type { DiscoverTarget } from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { DiscoverCard, useRailCardWidth } from "../DiscoverCard";
import { Text } from "../ThemedText";
import { textStyles } from "../typography";

export function DiscoverRail({
  api,
  title,
  targets,
}: {
  api: Api;
  title: string;
  targets: DiscoverTarget[];
}) {
  const width = useRailCardWidth(targets[0]?.kind === "music" ? "square" : "poster");
  return (
    <View style={{ marginVertical: 10 }}>
      <Text accessibilityRole="header" style={textStyles.section}>
        {title}
      </Text>
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        horizontal
        data={targets}
        keyExtractor={({ kind, item }) => `${kind}:${item.entity}:${item.id}`}
        showsHorizontalScrollIndicator={false}
        style={{ marginHorizontal: -10 }}
        contentContainerStyle={{ paddingVertical: 6 }}
        renderItem={({ item: target }) => <DiscoverCard api={api} target={target} width={width} />}
      />
    </View>
  );
}
