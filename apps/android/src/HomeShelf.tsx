import { useState, type ReactElement } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import { themeMetrics } from "@foxytail/design";
import { FocusRow, type RowAnchor } from "./FocusRow";
import { Icon } from "./Icon";
import { usePalette } from "./palette";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { textStyles } from "./typography";

function SeeAll({ label, action }: { label: string; action: () => void }) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const { theme } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={action}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 4,
        minHeight: 36,
        paddingLeft: 14,
        paddingRight: 10,
        borderRadius: themeMetrics(theme).radius,
        backgroundColor: focused ? palette.hairlineStrong : "transparent",
        outlineColor: palette.accent,
        outlineStyle: "solid",
        outlineWidth: focused ? 2 : 0,
        outlineOffset: 2,
      }}
    >
      <Text style={[textStyles.label, { color: focused ? palette.text : palette.muted }]}>
        See all
      </Text>
      <Icon name="chevronRight" size={16} color={focused ? palette.text : palette.muted} />
    </Pressable>
  );
}

export function HomeShelf<Entry extends { id: string }>({
  title,
  entries,
  more,
  render,
  anchor,
}: {
  title: string;
  entries: Entry[];
  more?: { label: string; action: () => void };
  render: (entry: Entry) => ReactElement;
  anchor: RowAnchor;
}) {
  return (
    <View onLayout={anchor.onLayout} style={{ marginBottom: 24 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          marginBottom: 4,
        }}
      >
        <Text accessibilityRole="header" style={textStyles.section}>
          {title}
        </Text>
        {more && <SeeAll label={more.label} action={more.action} />}
      </View>
      <FocusRow anchor={anchor.anchor}>
        <FlatList
          removeClippedSubviews={!Platform.isTV}
          horizontal
          data={entries}
          keyExtractor={(entry) => entry.id}
          showsHorizontalScrollIndicator={false}
          initialNumToRender={8}
          maxToRenderPerBatch={6}
          windowSize={5}
          style={{ marginHorizontal: -12 }}
          contentContainerStyle={{ paddingHorizontal: 6, paddingVertical: 6 }}
          renderItem={({ item }) => render(item)}
        />
      </FocusRow>
    </View>
  );
}
