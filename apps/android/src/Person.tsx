import { useEffect, useState } from "react";
import { FlatList, Platform, View } from "react-native";
import { get_person, type Api } from "@foxytail/sdk";
import type { PersonDetail } from "@foxytail/contracts";
import { titlePosterIcons, type TitleTarget } from "@foxytail/features";
import { Button, Loading, pageScroll, useStyles } from "./controls";
import { MediaPoster, usePosterColumns } from "./MediaPoster";
import { PersonPhoto } from "./PersonPhoto";
import { Text } from "./ThemedText";
import { textStyles } from "./typography";
import { useBack, type ReturnTo } from "./useBack";

export function Person({
  api,
  name,
  run,
  returnTo,
  openTitle,
}: {
  api: Api;
  name: string;
  run: (work: () => Promise<void>) => Promise<void>;
  returnTo: ReturnTo;
  openTitle: (target: TitleTarget) => void;
}) {
  const styles = useStyles();
  const grid = usePosterColumns();
  const [person, setPerson] = useState<PersonDetail | null>(null);
  useBack(returnTo.action);
  useEffect(() => {
    let current = true;
    void run(async () => {
      const found = await get_person(api, { name });
      if (current) setPerson(found);
    });
    return () => {
      current = false;
    };
  }, [api, name, run]);
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      {...grid.window}
      data={person?.titles ?? []}
      keyExtractor={(title) => `${title.type}:${title.id}`}
      ListHeaderComponent={
        <>
          <View style={styles.row}>
            <Button preferredFocus icon="back" title={returnTo.label} action={returnTo.action} />
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 20, marginVertical: 16 }}>
            <PersonPhoto
              api={api}
              name={name}
              profile={person?.profile}
              size={Platform.isTV ? 104 : 96}
              image="w342"
            />
            <Text accessibilityRole="header" style={[textStyles.display, { flex: 1 }]}>
              {person?.name ?? name}
            </Text>
          </View>
        </>
      }
      ListEmptyComponent={person === null ? <Loading /> : undefined}
      renderItem={({ item: title }) => (
        <MediaPoster
          api={api}
          icon={titlePosterIcons[title.type]}
          artwork={title.artwork}
          title={title.title}
          meta={[title.year, title.role].filter(Boolean).join(" · ") || undefined}
          watched={title.watched}
          columns={grid.columns}
          open={() => openTitle({ type: title.type, id: title.id })}
        />
      )}
    />
  );
}
