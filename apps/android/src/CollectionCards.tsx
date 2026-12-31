import { useState, useSyncExternalStore } from "react";
import { FlatList, Platform, Pressable, View } from "react-native";
import type { Collection } from "@foxytail/contracts";
import { themeMetrics } from "@foxytail/design";
import { collectionHue, type Collections } from "@foxytail/features";
import { useActionMenu, type MenuEntry } from "./ActionMenu";
import { Chip, ChipRow, LoadFailed, Loading, pageScroll } from "./controls";
import { EmptyCatalog } from "./EmptyCatalog";
import { Icon } from "./Icon";
import { Text } from "./ThemedText";
import { useTheme } from "./ThemeProvider";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
import { useCardColumns } from "./useCardColumns";
import { useEndlessList } from "./useEndlessList";
import { usePullToRefresh } from "./usePullToRefresh";
import { gridWindow } from "./gridWindow";

const cardWidth = Platform.isTV ? 190 : 170;

function CollectionCard({
  collection,
  width,
  open,
  entries,
}: {
  collection: Collection;
  width: `${number}%`;
  open: () => void;
  entries: () => MenuEntry[];
}) {
  const { theme } = useTheme();
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  const metrics = themeMetrics(theme);
  const count = `${collection.entryCount} ${collection.entryCount === 1 ? "item" : "items"}`;
  const hue = collectionHue(collection.name);
  const { pressProps, menu } = useActionMenu(collection.name, entries);
  return (
    <View style={{ width, padding: metrics.gap / 2 }}>
      <Pressable
        {...pressProps}
        accessibilityRole="button"
        accessibilityLabel={`${collection.name}, ${count}`}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onPress={open}
        style={({ pressed }) => ({
          gap: 8,
          transform: [{ scale: focused ? 1.03 : pressed ? 0.98 : 1 }],
        })}
      >
        <View
          style={{
            aspectRatio: 16 / 9,
            borderRadius: metrics.radius,
            alignItems: "center",
            justifyContent: "center",
            borderWidth: 1,
            borderColor: palette.hairline,
            backgroundImage: `linear-gradient(145deg, hsl(${hue}, 48%, 46%) 0%, hsl(${(hue + 40) % 360}, 42%, 20%) 100%)`,
            outlineColor: palette.accent,
            outlineStyle: "solid",
            outlineWidth: focused ? 2 : 0,
            outlineOffset: 3,
          }}
        >
          <Icon name="collections" size={Platform.isTV ? 28 : 34} color="#ffffff" />
        </View>
        <View>
          <Text
            numberOfLines={1}
            style={[textStyles.label, { color: focused ? palette.accent : palette.text }]}
          >
            {collection.name}
          </Text>
          <Text style={[textStyles.small, { color: palette.muted }]}>{count}</Text>
        </View>
      </Pressable>
      {menu}
    </View>
  );
}

export function CollectionCards({
  model,
  run,
  open,
  rename,
  remove,
}: {
  model: Collections;
  run: (work: () => Promise<void>) => Promise<void>;
  open: (collection: Collection) => void;
  rename: (collection: Collection) => void;
  remove: (collection: Collection) => void;
}) {
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const columns = useCardColumns(cardWidth);
  const pullRefresh = usePullToRefresh(run, () => model.refresh());
  const disabled = state.loading || state.busy;
  const endless = useEndlessList(
    Boolean(state.collectionCursor),
    disabled,
    () => void run(() => model.more("collections")),
  );
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      refreshControl={pullRefresh}
      key={columns}
      numColumns={columns}
      {...gridWindow}
      {...endless}
      accessibilityLabel="Collections"
      data={state.collections}
      keyExtractor={(collection) => collection.id}
      ListHeaderComponent={
        state.libraries.length > 1 ? (
          <ChipRow>
            <Chip
              title="All libraries"
              disabled={disabled}
              selected={!state.library}
              action={() => void run(() => model.filter(""))}
            />
            {state.libraries.map((library) => (
              <Chip
                key={library.id}
                title={library.name}
                disabled={disabled}
                selected={state.library === library.id}
                action={() => void run(() => model.filter(library.id))}
              />
            ))}
          </ChipRow>
        ) : undefined
      }
      ListEmptyComponent={
        state.loading ? (
          <Loading label="Loading saved items" />
        ) : state.failed ? (
          <LoadFailed retry={() => void run(() => model.refresh())} />
        ) : (
          <EmptyCatalog title="No collections yet" />
        )
      }
      renderItem={({ item: collection }) => (
        <CollectionCard
          collection={collection}
          width={`${100 / columns}%`}
          open={() => open(collection)}
          entries={() => [
            { title: "Open", icon: "collections", action: () => open(collection) },
            { title: "Rename", icon: "edit", disabled, action: () => rename(collection) },
            {
              title: "Delete collection",
              icon: "trash",
              destructive: true,
              disabled,
              action: () => remove(collection),
            },
          ]}
        />
      )}
    />
  );
}
