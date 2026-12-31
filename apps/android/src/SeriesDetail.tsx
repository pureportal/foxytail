import { useState } from "react";
import { Text } from "./ThemedText";
import { FlatList, Platform, View } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item } from "@foxytail/contracts";
import {
  canFollowSeries,
  seasonLabels,
  seriesOverview,
  startFromEpisode,
  type RelatedTitleFilter,
  type TelevisionLibrary,
  type VideoQueue,
  type VideoQueueStart,
} from "@foxytail/features";
import { ArtworkEditor } from "./ArtworkEditor";
import { Button, Loading, pageScroll, useStyles } from "./controls";
import { EpisodeRow } from "./EpisodeRow";
import { MediaHero } from "./MediaPoster";
import { OverviewText } from "./OverviewText";
import { DownloadAction } from "./offline/DownloadAction";
import { RememberedLanguages } from "./RememberedLanguages";
import { SegmentEditor } from "./SegmentEditor";
import {
  KeyCrew,
  TitleAbout,
  TitleCast,
  TitleFacts,
  TitleSection,
  TitleTagline,
  TrailerButton,
} from "./TitleDetails";
import { TitleFranchises } from "./TitleFranchises";
import { TitleStateButtons } from "./TitleStateButtons";
import type { ReturnTo } from "./useBack";

export function SeriesDetail({
  api,
  admin,
  child,
  back,
  model,
  state,
  run,
  play,
  playback,
  playNext,
  browse,
  openPerson,
  tag,
  editCatalog,
  openFranchise,
}: {
  api: Api;
  admin: boolean;
  child: boolean;
  back: ReturnTo;
  model: TelevisionLibrary;
  state: ReturnType<TelevisionLibrary["getSnapshot"]>;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  playback: ReturnType<VideoQueue["getSnapshot"]>;
  playNext: (series?: string, from?: VideoQueueStart) => Promise<void>;
  browse: (related: RelatedTitleFilter) => void;
  openPerson: (name: string) => void;
  tag: (value: string) => void;
  editCatalog: () => void;
  openFranchise: (id: string) => void;
}) {
  const styles = useStyles();
  const [segmentsOf, setSegmentsOf] = useState<Item | null>(null);
  const selected = state.selected!;
  const show = selected.series;
  const details = selected.details;
  const overview = seriesOverview(selected.metadata) || (details?.overview ?? "");
  const firstAired = Number(details?.releaseDate?.slice(0, 4)) || null;
  const absoluteOrder = state.order === "absolute";
  const seasonItems =
    state.season == null
      ? []
      : state.episodes.flatMap((episode) => {
          const item = episode.available
            ? episode.versions.find((version) => version.available !== false)
            : undefined;
          return item && !item.protected ? [item.id] : [];
        });
  const season = absoluteOrder
    ? undefined
    : selected.seasons.find((season) => season.number === state.season);
  const seasonText = season && seasonLabels(season);
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      data={state.episodes}
      keyExtractor={(episode) => episode.occurrenceId}
      ListHeaderComponent={
        <>
          <View style={styles.row}>
            <Button icon="back" title={back.label} action={back.action} />
            {admin && (
              <ArtworkEditor
                api={api}
                kind="series"
                id={show.id}
                title={show.title}
                run={run}
                onChange={async (artwork) => model.updateArtwork(show.id, artwork)}
              />
            )}
            {admin && (
              <Button title="Edit series catalog" disabled={state.loading} action={editCatalog} />
            )}
          </View>
          <MediaHero api={api} artwork={show.artwork} title={show.title}>
            <TitleFacts
              details={details}
              year={firstAired}
              genres={show.genres}
              extra={[
                show.episodeCount > 0 ? `${show.episodeCount} episodes` : "",
                show.availableCount < show.episodeCount ? `${show.availableCount} available` : "",
              ]}
              watched={{ label: `${show.watchedCount} watched`, shown: show.watchedCount > 0 }}
            />
            <TitleTagline details={details} />
            {overview !== "" && <OverviewText text={overview} />}
            <KeyCrew details={details} openPerson={openPerson} />
            {show.availableCount === 0 && <Text style={styles.muted}>Not on disk</Text>}
            <View style={styles.row}>
              <Button
                primary
                preferredFocus
                icon="play"
                title="Play next"
                disabled={state.loading || playback.busy || show.availableCount === 0}
                action={() => void run(() => playNext(show.id))}
              />
              <Button
                icon="shuffle"
                title="Shuffle"
                disabled={state.loading || playback.busy || show.availableCount === 0}
                action={() => void run(() => playNext(show.id, { shuffle: true }))}
              />
              {canFollowSeries(show, child) && (
                <Button
                  icon="bell"
                  title={show.followed ? "Following" : "Follow"}
                  alternatives={["Following"]}
                  selected={show.followed}
                  disabled={state.loading}
                  action={() => void run(() => model.setFollowed(show, !show.followed))}
                />
              )}
              <TrailerButton details={details} run={run} />
              <TitleStateButtons
                type="series"
                favorite={show.favorite}
                watched={show.episodeCount > 0 && show.watchedCount === show.episodeCount}
                started={show.watchedCount > 0}
                disabled={state.loading}
                onFavorite={(favorite) => void run(() => model.setFavorite(show.id, favorite))}
                onWatched={(watched) => void run(() => model.setWatched(show.id, watched))}
                watchlisted={show.watchlisted}
                onWatchlisted={(watchlisted) =>
                  void run(() => model.setWatchlisted(show.id, watchlisted))
                }
              />
            </View>
          </MediaHero>
          <RememberedLanguages api={api} title={{ kind: "series", id: show.id }} run={run}>
            {playback.queue?.series?.id === show.id && (
              <>
                {playback.queue.status !== "complete" && (
                  <Button
                    icon="play"
                    title="Resume queue"
                    disabled={playback.busy || playback.queue.status === "blocked"}
                    action={() => void run(() => playNext())}
                  />
                )}
                {playback.queue.status === "complete" && <Text>Queue finished.</Text>}
                {playback.queue.reason === "episode_unavailable" && (
                  <Text>
                    Episode{" "}
                    {playback.queue.current?.number ?? playback.queue.current?.absoluteNumber} is
                    unavailable.
                  </Text>
                )}
                {playback.queue.reason === "order_changed" && (
                  <Text>The episode order changed. Play next to rebuild the queue.</Text>
                )}
                {playback.queue.reason === "library_unavailable" && (
                  <Text>The library is unavailable. Check its folder and scan it again.</Text>
                )}
              </>
            )}
          </RememberedLanguages>
          <TitleSection title="Episodes">
            <View style={styles.row}>
              {(["aired", "absolute"] as const).map((order) => (
                <Button
                  key={order}
                  title={order === "aired" ? "By season" : "Absolute"}
                  selected={state.order === order}
                  disabled={state.loading}
                  action={() => void run(() => model.filter(order, null))}
                />
              ))}
              {state.orders.map((order) => (
                <Button
                  key={order.id}
                  title={order.name}
                  selected={state.order === order.id}
                  disabled={state.loading}
                  action={() => void run(() => model.filter(order.id, null))}
                />
              ))}
            </View>
            {!absoluteOrder && selected.seasons.length > 0 && (
              <View style={styles.row}>
                {[...selected.seasons]
                  .sort((left, right) => left.number - right.number)
                  .map((season) => (
                    <Button
                      key={season.id}
                      title={season.number === 0 ? "Specials" : `Season ${season.number}`}
                      selected={state.season === season.number}
                      disabled={state.loading}
                      action={() => void run(() => model.filter(state.order, season.number))}
                    />
                  ))}
                <Button
                  title="All seasons"
                  selected={state.season == null}
                  disabled={state.loading}
                  action={() => void run(() => model.filter(state.order, null))}
                />
              </View>
            )}
            {season && seasonText && state.episodes.some((episode) => episode.versions.length) && (
              <View style={styles.row}>
                <Button
                  icon={season.watched ? "refresh" : "check"}
                  title={seasonText.watched}
                  alternatives={[seasonLabels({ ...season, watched: !season.watched }).watched]}
                  disabled={state.loading}
                  action={() => void run(() => model.seasonWatched(season.number, !season.watched))}
                />
                {seasonItems.length > 1 && (
                  <DownloadAction
                    items={seasonItems}
                    title={seasonText.name}
                    label={seasonText.download}
                  />
                )}
              </View>
            )}
          </TitleSection>
        </>
      }
      ListEmptyComponent={
        state.loading ? (
          <Loading label="Loading episodes" />
        ) : (
          <Text style={[styles.muted, { marginVertical: 12 }]}>No episodes in this selection</Text>
        )
      }
      renderItem={({ item: episode }) => (
        <EpisodeRow
          episode={episode}
          absolute={absoluteOrder}
          seasonSelected={state.season != null}
          loading={state.loading}
          play={(item) => void run(() => play(item))}
          playFrom={(entry) =>
            void run(() => playNext(show.id, startFromEpisode(state.order, entry)))
          }
          watched={(entry) => void run(() => model.watched(entry.id, !entry.watched))}
          editSegments={admin ? setSegmentsOf : undefined}
        />
      )}
      ListFooterComponent={
        <>
          {state.episodeCursor && (
            <Button
              title="More episodes"
              disabled={state.loading}
              action={() => void run(() => model.moreEpisodes())}
            />
          )}
          <TitleCast api={api} details={details} openPerson={openPerson} />
          <TitleFranchises api={api} run={run} filter={{ seriesId: show.id }} open={openFranchise}>
            <TitleAbout details={details} browse={browse} openPerson={openPerson} tag={tag} />
          </TitleFranchises>
          {segmentsOf && (
            <SegmentEditor api={api} item={segmentsOf} close={() => setSegmentsOf(null)} />
          )}
        </>
      }
    />
  );
}
