import { useEffect, useState } from "react";
import { FlatList, Platform, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import {
  loadPerson,
  titlePosterIcons,
  type DiscoverKind,
  type PersonProfile,
  type TitleTarget,
} from "@foxytail/features";
import { Button, Loading, pageScroll, useStyles } from "./controls";
import { DiscoverRail } from "./discover/DiscoverRail";
import { MediaPoster, usePosterColumns } from "./MediaPoster";
import { OverviewText } from "./OverviewText";
import { PersonPhoto } from "./PersonPhoto";
import { Text } from "./ThemedText";
import { textStyles } from "./typography";
import { useBack, type ReturnTo } from "./useBack";
import { gridWindow } from "./gridWindow";

function PersonHeading({
  api,
  name,
  person,
}: {
  api: Api;
  name: string;
  person: PersonProfile | null;
}) {
  const styles = useStyles();
  return (
    <View style={{ flexDirection: "row", gap: 20, marginVertical: 16 }}>
      <PersonPhoto
        api={api}
        name={name}
        profile={person?.profile}
        size={Platform.isTV ? 120 : 96}
        image="w342"
      />
      <View style={{ flex: 1, gap: 6 }}>
        <Text accessibilityRole="header" style={textStyles.display}>
          {person?.name ?? name}
        </Text>
        {person?.life ? <Text style={styles.muted}>{person.life}</Text> : null}
        {person?.biography ? <OverviewText text={person.biography} /> : null}
      </View>
    </View>
  );
}

export function Person({
  api,
  name,
  child,
  run,
  returnTo,
  openTitle,
}: {
  api: Api;
  name: string;
  child: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  returnTo: ReturnTo;
  openTitle: (target: TitleTarget) => void;
}) {
  const styles = useStyles();
  const columns = usePosterColumns();
  const [person, setPerson] = useState<PersonProfile | null>(null);
  useBack(returnTo.action);
  useEffect(() => {
    let current = true;
    void run(async () => {
      const found = await loadPerson(api, name, { child });
      if (!current) return;
      setPerson(found);
      if (found.failure) throw found.failure;
    });
    return () => {
      current = false;
    };
  }, [api, name, run, child]);
  const owned = person?.owned ?? [];
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      key={columns}
      numColumns={columns}
      {...gridWindow}
      data={owned}
      keyExtractor={(title) => `${title.type}:${title.id}`}
      ListHeaderComponent={
        <>
          <View style={styles.row}>
            <Button preferredFocus icon="back" title={returnTo.label} action={returnTo.action} />
          </View>
          <PersonHeading api={api} name={name} person={person} />
          {owned.length > 0 && (
            <Text accessibilityRole="header" style={textStyles.section}>
              In your library
            </Text>
          )}
        </>
      }
      ListEmptyComponent={person === null ? <Loading /> : undefined}
      ListFooterComponent={
        person && person.others.length > 0 ? (
          <DiscoverRail
            api={api}
            title={owned.length > 0 ? "More titles" : "Known for"}
            targets={person.others.map((item) => ({
              kind: item.kind as DiscoverKind,
              item,
              integration: person.integration,
            }))}
          />
        ) : undefined
      }
      renderItem={({ item: title }) => (
        <MediaPoster
          api={api}
          icon={titlePosterIcons[title.type]}
          artwork={title.artwork}
          title={title.title}
          meta={[title.year, title.role].filter(Boolean).join(" · ") || undefined}
          watched={title.watched}
          columns={columns}
          open={() => openTitle({ type: title.type, id: title.id })}
        />
      )}
    />
  );
}
