import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { FollowedSeries, UpcomingEpisode } from "@foxytail/contracts";
import {
  loadComingUp,
  message,
  seriesDiscoverTarget,
  setSeriesFollowed,
  upcomingDays,
  upcomingEpisodeLabel,
  type ComingUp as Content,
} from "@foxytail/features";
import { Button, Loading, pageScroll, useStyles } from "./controls";
import { useDiscover } from "./discover/DiscoverProvider";
import { EmptyCatalog } from "./EmptyCatalog";
import { PageHeading } from "./PageHeading";
import { PosterEntry } from "./PosterEntry";
import { Text } from "./ThemedText";
import { TitleSection } from "./TitleDetails";
import { usePullToRefresh } from "./usePullToRefresh";

export function ComingUp({
  api,
  run,
  discover,
}: {
  api: Api;
  run: (work: () => Promise<void>) => Promise<void>;
  discover: () => void;
}) {
  const styles = useStyles();
  const { openDiscovered, openTitle } = useDiscover();
  const [content, setContent] = useState<Content | null>(null);
  const [unfollowing, setUnfollowing] = useState<string | null>(null);
  const load = useCallback(async () => setContent(await loadComingUp(api)), [api]);
  useEffect(() => {
    void run(load);
  }, [load, run]);
  const pullRefresh = usePullToRefresh(run, load);
  const unfollow = (series: FollowedSeries) => {
    setUnfollowing(series.tmdbId);
    void run(async () => {
      await setSeriesFollowed(api, series.tmdbId, false);
      await load();
    }).finally(() => setUnfollowing(null));
  };
  const open = (series: FollowedSeries | UpcomingEpisode) => {
    if (series.seriesId) openTitle({ type: "series", id: series.seriesId });
    else openDiscovered(seriesDiscoverTarget(series));
  };
  return (
    <ScrollView {...pageScroll} refreshControl={pullRefresh}>
      <PageHeading title="Coming up" />
      {content === null && <Loading />}
      {content?.followed.length === 0 && (
        <EmptyCatalog title="You don’t follow any series">
          <Button primary icon="discover" title="Find series" action={discover} />
        </EmptyCatalog>
      )}
      {content && content.followed.length > 0 && (
        <>
          {content.upcoming.length === 0 && (
            <Text style={styles.muted}>No new episodes announced.</Text>
          )}
          {upcomingDays(content.upcoming).map((day) => (
            <TitleSection key={day.date} title={day.label}>
              <View>
                {day.episodes.map((episode) => (
                  <PosterEntry
                    key={episode.id}
                    api={api}
                    poster={episode.poster}
                    icon="series"
                    title={episode.title}
                    detail={upcomingEpisodeLabel(episode)}
                    open={() => open(episode)}
                  />
                ))}
              </View>
            </TitleSection>
          ))}
          <TitleSection title="Following">
            <View>
              {content.followed.map((series) => (
                <View
                  key={series.tmdbId}
                  style={{ flexDirection: "row", alignItems: "center", gap: 8 }}
                >
                  <PosterEntry
                    api={api}
                    poster={series.poster}
                    icon="series"
                    title={series.title}
                    open={() => open(series)}
                    menu={() => [
                      { title: "Details", icon: "info", action: () => open(series) },
                      {
                        title: "Unfollow",
                        icon: "bell",
                        disabled: unfollowing !== null,
                        action: () => unfollow(series),
                      },
                    ]}
                  >
                    {series.error && <Text style={styles.error}>{message(series.error)}</Text>}
                  </PosterEntry>
                  <Button
                    title="Unfollow"
                    label={`Unfollow ${series.title}`}
                    disabled={unfollowing !== null}
                    action={() => unfollow(series)}
                  />
                </View>
              ))}
            </View>
          </TitleSection>
        </>
      )}
    </ScrollView>
  );
}
