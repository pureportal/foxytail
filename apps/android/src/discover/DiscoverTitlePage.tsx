import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { ScrollView, View } from "react-native";
import type { Identity } from "@foxytail/contracts";
import {
  canFollowDiscovered,
  discoverReference,
  discoverRequestOptions,
  DiscoverTitle,
  isProviderDiscoverKind,
  providerTitleFacts,
  type DiscoverTarget,
} from "@foxytail/features";
import type { Api } from "@foxytail/sdk";
import { artworkFill } from "../ArtworkImage";
import { Button, Loading, pageScroll, useStyles } from "../controls";
import { DiscoverImage } from "../DiscoverImage";
import { Hero } from "../MediaPoster";
import { OverviewText } from "../OverviewText";
import { Text } from "../ThemedText";
import { useTheme } from "../ThemeProvider";
import {
  KeyCrew,
  TitleAbout,
  TitleCast,
  TitleFacts,
  TitleTagline,
  TrailerButton,
} from "../TitleDetails";
import { usePalette } from "../palette";
import { textStyles } from "../typography";
import { useBack, type ReturnTo } from "../useBack";
import { libraryTarget, useDiscover } from "./DiscoverProvider";
import { DiscoverRail } from "./DiscoverRail";
import { DiscoverRequest } from "./DiscoverRequest";

export function DiscoverTitlePage({
  api,
  identity,
  target,
  run,
  returnTo,
  openPerson,
  openTag,
  openShelf,
}: {
  api: Api;
  identity: Identity;
  target: DiscoverTarget;
  run: (work: () => Promise<void>) => Promise<void>;
  returnTo: ReturnTo;
  openPerson: (name: string) => void;
  openTag: (keyword: string) => void;
  openShelf: () => void;
}) {
  const styles = useStyles();
  const palette = usePalette();
  const { theme } = useTheme();
  const discover = useDiscover();
  const { viewer } = discover;
  const { kind } = target;
  const model = useMemo(
    () => new DiscoverTitle(api, discoverReference(target), viewer, target),
    [api, target, viewer],
  );
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [settled, setSettled] = useState<DiscoverTitle | null>(null);
  useBack(returnTo.action);
  useEffect(() => {
    void run(async () => {
      await model.load();
      setSettled(model);
    });
  }, [model, run]);
  const item = state.item ?? target.item;
  const { details } = state;
  const facts = details?.title;
  const provider = isProviderDiscoverKind(kind);
  const overview = item.overview ?? facts?.overview;
  const owned = libraryTarget(item);
  const openLibrary = owned
    ? () => discover.openTitle(owned)
    : provider && item.inLibrary
      ? openShelf
      : null;
  const followed = discover.followed.has(item.id);
  return (
    <ScrollView {...pageScroll}>
      <View style={styles.row}>
        <Button icon="back" title={returnTo.label} action={returnTo.action} />
      </View>
      <Hero
        framed={false}
        align="start"
        title={item.title}
        shape={kind === "music" ? "square" : "poster"}
        poster={
          item.poster ? (
            <DiscoverImage api={api} file={item.poster} size="w500" style={artworkFill} />
          ) : undefined
        }
        backdrop={
          theme.layout.backdrops && item.backdrop ? (
            <DiscoverImage api={api} file={item.backdrop} size="w1280" style={artworkFill} />
          ) : undefined
        }
      >
        {settled === model ? (
          <>
            {item.creators.length > 0 && (
              <Text style={[textStyles.label, { color: palette.text }]}>
                {item.creators.join(", ")}
              </Text>
            )}
            {provider ? (
              <TitleFacts
                genres={facts?.genres ?? []}
                extra={providerTitleFacts(item, details ?? null)}
              />
            ) : (
              <TitleFacts details={facts} year={item.year} genres={facts?.genres ?? []} />
            )}
            <TitleTagline details={facts} />
            {overview ? <OverviewText text={overview} /> : null}
            <KeyCrew details={facts} openPerson={openPerson} />
            <DiscoverRequest
              model={model}
              state={state}
              options={discoverRequestOptions(state, kind, viewer)}
              request={() => discover.request(item, () => model.request())}
              requestVersion={(resolution) =>
                discover.request(item, () => model.requestVersion(resolution))
              }
              openRequests={discover.openRequests}
              openLibrary={openLibrary}
            >
              {canFollowDiscovered(kind, item, identity.child) && (
                <Button
                  icon="bell"
                  title={followed ? "Following" : "Follow"}
                  alternatives={["Following"]}
                  selected={followed}
                  action={() => discover.follow(item.id, !followed)}
                />
              )}
              <TrailerButton details={facts} run={run} />
            </DiscoverRequest>
          </>
        ) : (
          <Loading label="Loading title" />
        )}
      </Hero>
      <TitleCast api={api} details={facts} openPerson={openPerson} />
      {details && details.similar.length > 0 && (
        <DiscoverRail
          api={api}
          title="More like this"
          targets={details.similar.map((similar) => ({
            kind,
            item: similar,
            integration: details.integrationId,
          }))}
        />
      )}
      <TitleAbout details={facts} openPerson={openPerson} tag={openTag} />
    </ScrollView>
  );
}
