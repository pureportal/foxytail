import { Text } from "./ThemedText";
import { useEffect, useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item, TelevisionReviewPage, TelevisionSeries } from "@foxytail/contracts";
import {
  activeFilterCount,
  type TelevisionLibrary,
  defaultSeriesFilters,
  filterValues,
  seriesCardMeta,
  seriesOverview,
  titleSorts,
  type RelatedTitleFilter,
  type SeriesFilters,
  type VideoQueue,
  type VideoQueueStart,
  type TitleTarget,
} from "@foxytail/features";
import { ArtworkDialog, ArtworkEditor } from "./ArtworkEditor";
import { seriesActions } from "./catalogActions";
import { TitleStateButtons } from "./TitleStateButtons";
import { pageScroll, Button, IconButton, Input, SearchField, useStyles, Loading } from "./controls";
import { AddCatalogTitle } from "./AddCatalogTitle";
import { ManageLibraries } from "./ManageLibraries";
import { EmptyCatalog } from "./EmptyCatalog";
import { EpisodeRow } from "./EpisodeRow";
import { DownloadAction } from "./offline/DownloadAction";
import { LibraryFilter } from "./LibraryFilter";
import { HeroOverview, MediaHero, MediaPoster, usePosterColumns } from "./MediaPoster";
import { TelevisionEditor } from "./TelevisionEditor";
import { CategoryTabs, TitleBrowsing } from "./TitleBrowsing";
import { PageHeading } from "./PageHeading";
import { LibraryViewTabs } from "./LibraryViewTabs";
import {
  KeyCrew,
  TitleAbout,
  TitleCast,
  TitleFacts,
  TitleSection,
  TitleTagline,
  TrailerButton,
} from "./TitleDetails";
import { RememberedLanguages } from "./RememberedLanguages";
import { TitleFranchises } from "./TitleFranchises";
import { useBack, type ReturnTo } from "./useBack";
import type { BrowsingMemory } from "./browsingMemory";
import { useListMemory } from "./useListMemory";
import { usePullToRefresh } from "./usePullToRefresh";

const seriesKinds = ["series", "anime"] as const;
const categoryLabels = { standard: "Series", anime: "Anime", adult: "Adult" } as const;

export function Television({
  api,
  model,
  admin,
  run,
  play,
  queue,
  playNext,
  initialSeries,
  returnTo,
  openFranchise,
  openFranchises,
  focusViewTabs,
  manageLibraries,
  browsingMemory,
}: {
  api: Api;
  model: TelevisionLibrary;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  queue: VideoQueue;
  playNext: (series?: string, from?: VideoQueueStart) => Promise<void>;
  initialSeries?: string | null;
  returnTo?: ReturnTo;
  openFranchise: (id: string, from: TitleTarget) => void;
  openFranchises: () => void;
  focusViewTabs: boolean;
  manageLibraries: () => void;
  browsingMemory: BrowsingMemory;
}) {
  const styles = useStyles();
  const grid = usePosterColumns();
  const [editingCatalog, setEditingCatalog] = useState(false);
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const playback = useSyncExternalStore(queue.subscribe, queue.getSnapshot);
  const [query, setQuery] = useState("");
  const [resultFocus, setResultFocus] = useState(false);
  const [filesOpen, setFilesOpen] = useState(false);
  const [artworkSeries, setArtworkSeries] = useState<TelevisionSeries | null>(null);
  const [review, setReview] = useState<TelevisionReviewPage["items"][number] | null>(null);
  const [series, setSeries] = useState("");
  const [title, setTitle] = useState("");
  const [season, setSeason] = useState("");
  const [episodes, setEpisodes] = useState("");
  const [absolute, setAbsolute] = useState("");
  const [opening, setOpening] = useState(initialSeries ?? null);
  useEffect(() => {
    let disposed = false;
    let forget = () => {};
    void run(async () => {
      const filters = await browsingMemory.restore("series", defaultSeriesFilters, titleSorts);
      if (disposed) return;
      const list = Promise.all([model.refresh("", filters), model.loadFacets()]);
      await Promise.all([
        list,
        initialSeries ? model.select(initialSeries).finally(() => setOpening(null)) : null,
      ]);
      if (disposed) return;
      forget = model.subscribe(() =>
        browsingMemory.remember("series", { ...model.getSnapshot().filters, related: null }),
      );
    });
    return () => {
      disposed = true;
      forget();
      model.close();
    };
  }, [model, run, initialSeries, browsingMemory]);
  useEffect(() => {
    const selected = model.getSnapshot();
    if (selected.selected && playback.queue?.series?.id === selected.selected.series.id)
      void run(() => model.filter(selected.order, selected.season));
  }, [
    model,
    playback.queue?.id,
    playback.queue?.position,
    playback.queue?.status === "complete",
    run,
  ]);
  const memory = useListMemory<TelevisionSeries>("series");
  const openSeries = (id: string) => {
    memory.remember(id);
    setOpening(id);
    void run(() => model.select(id).finally(() => setOpening(null)));
  };
  const back =
    returnTo && state.selected?.series.id === initialSeries
      ? returnTo
      : { label: "Back to series", action: () => model.close() };
  useBack(back.action, Boolean(state.selected) && !editingCatalog);
  useBack(() => setEditingCatalog(false), editingCatalog);
  useBack(() => {
    setFilesOpen(false);
    setReview(null);
  }, filesOpen);
  const apply = (change: Partial<SeriesFilters>) =>
    void run(() => model.refresh(query, { ...state.filters, ...change }));
  const browse = (related: RelatedTitleFilter) => {
    setQuery("");
    void run(() => model.refresh("", { ...defaultSeriesFilters, related }));
  };
  const tag = (value: string) => {
    setQuery("");
    void run(() =>
      model.refresh("", {
        ...state.filters,
        tags: filterValues([...state.filters.tags, value]),
      }),
    );
  };
  const pullRefresh = usePullToRefresh(run, () =>
    Promise.all([model.refresh(query, state.filters), model.loadFacets()]),
  );
  const active = activeFilterCount(state.filters);
  const clearFilters = () =>
    void run(() =>
      model.refresh(query, {
        ...defaultSeriesFilters,
        category: state.filters.category,
        sort: state.filters.sort,
        order: state.filters.order,
      }),
    );
  const resetBrowsing = () => {
    setQuery("");
    void run(() =>
      model.refresh("", {
        ...defaultSeriesFilters,
        sort: state.filters.sort,
        order: state.filters.order,
      }),
    );
  };
  if (!state.selected && opening) return <Loading label="Loading series" />;
  if (state.selected && editingCatalog)
    return <TelevisionEditor model={model} run={run} close={() => setEditingCatalog(false)} />;
  if (state.selected) {
    const selected = state.selected;
    const show = selected.series;
    const details = selected.details;
    const overview = seriesOverview(selected.metadata) || (details?.overview ?? "");
    const firstAired = Number(details?.release_date?.slice(0, 4)) || null;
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
    const seasonName = state.season === 0 ? "Specials" : `Season ${state.season}`;
    return (
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        {...pageScroll}
        data={state.episodes}
        keyExtractor={(episode) => episode.occurrence_id}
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
                <Button
                  title="Edit series catalog"
                  disabled={state.loading}
                  action={() => setEditingCatalog(true)}
                />
              )}
            </View>
            <MediaHero api={api} artwork={show.artwork} title={show.title}>
              <TitleFacts
                details={details}
                year={firstAired}
                genres={show.genres}
                extra={[
                  show.episode_count > 0 ? `${show.episode_count} episodes` : "",
                  show.watched_count > 0 ? `${show.watched_count} watched` : "",
                  show.available_count < show.episode_count
                    ? `${show.available_count} available`
                    : "",
                ]}
              />
              <TitleTagline details={details} />
              {overview !== "" && <HeroOverview text={overview} />}
              <KeyCrew details={details} browse={browse} />
              <RememberedLanguages api={api} title={{ kind: "series", id: show.id }} run={run} />
              {show.available_count === 0 && <Text style={styles.muted}>Not on disk</Text>}
              <View style={styles.row}>
                <Button
                  primary
                  preferredFocus
                  icon="play"
                  title="Play next"
                  disabled={state.loading || playback.busy || show.available_count === 0}
                  action={() => void run(() => playNext(show.id))}
                />
                <TitleStateButtons
                  type="series"
                  favorite={show.favorite}
                  watched={show.episode_count > 0 && show.watched_count === show.episode_count}
                  started={show.watched_count > 0}
                  disabled={state.loading}
                  onFavorite={(favorite) => void run(() => model.setFavorite(show.id, favorite))}
                  onWatched={(watched) => void run(() => model.setWatched(show.id, watched))}
                  watchlisted={show.watchlisted}
                  onWatchlisted={(watchlisted) =>
                    void run(() => model.setWatchlisted(show.id, watchlisted))
                  }
                />
                <TrailerButton details={details} run={run} />
              </View>
            </MediaHero>
            {playback.queue?.series?.id === show.id && (
              <>
                {playback.queue.status !== "complete" && (
                  <View style={styles.row}>
                    <Button
                      icon="play"
                      title="Resume queue"
                      disabled={playback.busy || playback.queue.status === "blocked"}
                      action={() => void run(() => playNext())}
                    />
                  </View>
                )}
                {playback.queue.status === "complete" && <Text>Queue finished.</Text>}
                {playback.queue.reason === "episode_unavailable" && (
                  <Text>
                    Episode{" "}
                    {playback.queue.current?.number ?? playback.queue.current?.absolute_number} is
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
              {seasonItems.length > 1 && (
                <View style={styles.row}>
                  <DownloadAction
                    items={seasonItems}
                    title={seasonName}
                    label={
                      state.season === 0 ? "Download specials" : `Download season ${state.season}`
                    }
                  />
                </View>
              )}
            </TitleSection>
          </>
        }
        ListEmptyComponent={
          state.loading ? (
            <Loading label="Loading episodes" />
          ) : (
            <Text style={[styles.muted, { marginVertical: 12 }]}>
              No episodes in this selection
            </Text>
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
              void run(() =>
                playNext(show.id, {
                  start_episode_id: entry.id,
                  ...(state.order === "aired" || state.order === "absolute"
                    ? { order: state.order }
                    : { order_id: state.order }),
                }),
              )
            }
            watched={(entry) => void run(() => model.watched(entry.id, !entry.watched))}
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
            <TitleCast api={api} details={details} browse={browse} />
            <TitleFranchises
              api={api}
              run={run}
              filter={{ series_id: state.selected.series.id }}
              open={(id) =>
                openFranchise(id, {
                  type: "series",
                  id: state.selected!.series.id,
                })
              }
            />
            <TitleAbout details={details} browse={browse} tag={tag} />
          </>
        }
      />
    );
  }
  return (
    <FlatList
      removeClippedSubviews={!Platform.isTV}
      {...pageScroll}
      {...memory.listProps}
      refreshControl={pullRefresh}
      key={grid.columns}
      numColumns={grid.columns}
      onLayout={grid.onLayout}
      {...grid.window}
      data={filesOpen ? [] : state.series}
      keyExtractor={(series) => series.id}
      onEndReachedThreshold={1.5}
      onEndReached={() => {
        if (!filesOpen && state.seriesCursor && !state.loading) void run(() => model.moreSeries());
      }}
      ListHeaderComponent={
        filesOpen ? (
          <Button
            preferredFocus
            icon="back"
            title="Back to series"
            action={() => {
              setFilesOpen(false);
              setReview(null);
            }}
          />
        ) : (
          <>
            <PageHeading
              title="Series"
              tabs={
                <>
                  <LibraryViewTabs
                    franchises={false}
                    focused={focusViewTabs}
                    showLibrary={() => undefined}
                    showFranchises={openFranchises}
                  />
                  <CategoryTabs
                    value={state.filters.category}
                    categories={state.facets.categories}
                    labels={categoryLabels}
                    change={(category) => apply({ category })}
                  />
                </>
              }
            />
            <TitleBrowsing
              filters={state.filters}
              facets={state.facets}
              unit="episode"
              sorts={titleSorts}
              active={active}
              apply={apply}
              clear={clearFilters}
              search={
                <SearchField
                  style={{ flex: 1, minWidth: 200, maxWidth: 480 }}
                  accessibilityLabel="Search series"
                  placeholder="Titles or tags"
                  value={query}
                  onChangeText={setQuery}
                  maxLength={200}
                  returnKeyType="search"
                  onSubmitEditing={() => {
                    setResultFocus(true);
                    void run(() => model.refresh(query));
                  }}
                />
              }
              actions={
                <>
                  <IconButton
                    icon="refresh"
                    label="Refresh series"
                    action={() => void run(() => model.refresh(query))}
                  />
                  {admin && (
                    <Button
                      title="Unmatched"
                      label="Unmatched files"
                      disabled={state.loading}
                      action={() => {
                        setFilesOpen(true);
                        void run(() => model.reviews());
                      }}
                    />
                  )}
                  {admin && (
                    <ManageLibraries
                      api={api}
                      kinds={seriesKinds}
                      library={state.filters.library}
                      run={run}
                      manage={manageLibraries}
                    />
                  )}
                  {admin && (
                    <AddCatalogTitle
                      api={api}
                      kind="series"
                      onAdded={async () => {
                        await model.refresh(query, state.filters);
                        await model.loadFacets();
                      }}
                    />
                  )}
                </>
              }
              library={
                <LibraryFilter
                  api={api}
                  kinds={seriesKinds}
                  value={state.filters.library}
                  onChange={(library) => apply({ library })}
                />
              }
            />
          </>
        )
      }
      ListEmptyComponent={
        filesOpen ? undefined : state.loading ? (
          <Loading label="Loading series" />
        ) : (
          <EmptyCatalog
            title={state.query || active > 0 ? "No matching series" : "No series yet"}
            clear={state.query || active > 0 ? resetBrowsing : undefined}
          />
        )
      }
      renderItem={({ item, index }) => (
        <MediaPoster
          api={api}
          icon="series"
          artwork={item.artwork}
          ratings={item.ratings}
          title={item.title}
          columns={grid.columns}
          meta={seriesCardMeta(item)}
          watched={item.episode_count > 0 && item.watched_count === item.episode_count}
          progress={item.episode_count > 0 ? item.watched_count / item.episode_count : 0}
          unavailable={item.available_count === 0}
          open={() => {
            setReview(null);
            openSeries(item.id);
          }}
          {...memory.focusProps(item.id)}
          {...(resultFocus && !state.loading && index === 0
            ? { preferredFocus: true, onFocused: () => setResultFocus(false) }
            : {})}
          actions={() =>
            seriesActions({
              api,
              admin,
              run,
              id: item.id,
              libraryId: item.library_id,
              available: item.available_count > 0,
              state: {
                favorite: item.favorite,
                watched: item.episode_count > 0 && item.watched_count === item.episode_count,
                started: item.watched_count > 0,
                setFavorite: (favorite) => model.setFavorite(item.id, favorite),
                setWatched: (watched) => model.setWatched(item.id, watched),
              },
              open: () => {
                memory.remember(item.id);
                void run(() => model.select(item.id));
              },
              playNext: () => void run(() => playNext(item.id)),
              editArtwork: () => setArtworkSeries(item),
              manageLibraries,
            })
          }
        />
      )}
      ListFooterComponent={
        filesOpen ? (
          <>
            {state.loading && <Text style={styles.text}>Loading unmatched files</Text>}
            {!state.loading && state.reviews.length === 0 && (
              <Text style={styles.text}>No files need matching.</Text>
            )}
            {state.reviews.length > 0 && <Text style={styles.heading}>Match files</Text>}
            {state.reviews.map((entry) => (
              <View key={entry.item.id}>
                <Text style={styles.text}>{entry.item.title}</Text>
                <Button
                  title="Match"
                  action={() => {
                    setReview(entry);
                    setSeries("");
                    setTitle("");
                    setSeason("");
                    setEpisodes("");
                    setAbsolute("");
                  }}
                />
              </View>
            ))}
            {state.reviewCursor && (
              <Button
                title="More files"
                disabled={state.loading}
                action={() => void run(() => model.moreReviews())}
              />
            )}
            {review && (
              <View style={styles.item}>
                <Text style={styles.heading}>{review.item.title}</Text>
                <Button
                  preferredFocus
                  title="New series"
                  selected={!series}
                  action={() => setSeries("")}
                />
                {state.series
                  .filter(
                    (entry) =>
                      entry.library_id === review.item.library_id &&
                      entry.kind === review.item.kind,
                  )
                  .map((entry) => (
                    <Button
                      key={entry.id}
                      title={entry.title}
                      selected={series === entry.id}
                      action={() => setSeries(entry.id)}
                    />
                  ))}
                {!series && (
                  <>
                    <Text style={styles.text}>Series title</Text>
                    <Input
                      style={styles.input}
                      accessibilityLabel="Series title"
                      value={title}
                      onChangeText={setTitle}
                      maxLength={300}
                    />
                  </>
                )}
                <Text style={styles.text}>Season</Text>
                <Input
                  style={styles.input}
                  accessibilityLabel="Season"
                  value={season}
                  onChangeText={setSeason}
                  keyboardType="number-pad"
                />
                <Text style={styles.text}>Episodes</Text>
                <Input
                  style={styles.input}
                  accessibilityLabel="Episodes"
                  value={episodes}
                  onChangeText={setEpisodes}
                />
                <Text style={styles.text}>Absolute episodes</Text>
                <Input
                  style={styles.input}
                  accessibilityLabel="Absolute episodes"
                  value={absolute}
                  onChangeText={setAbsolute}
                />
                <Button
                  title="Save match"
                  disabled={state.loading}
                  action={() =>
                    void run(async () => {
                      const numbers = (value: string) => {
                        if (!value.trim()) return [];
                        if (!/^\d+(\s*,\s*\d+)*$/.test(value.trim()))
                          throw new Error("Enter episode numbers separated by commas.");
                        return value.split(",").map(Number);
                      };
                      if (season !== "" && !/^\d+$/.test(season))
                        throw new Error("Enter a season number.");
                      await model.assign(review.item.id, {
                        series_id: series || null,
                        series_title: series ? null : title,
                        season: season === "" ? null : Number(season),
                        episode_numbers: numbers(episodes),
                        absolute_episode_numbers: numbers(absolute),
                      });
                      setReview(null);
                    })
                  }
                />
                <Button title="Cancel" action={() => setReview(null)} />
              </View>
            )}
          </>
        ) : artworkSeries ? (
          <ArtworkDialog
            api={api}
            kind="series"
            id={artworkSeries.id}
            title={artworkSeries.title}
            run={run}
            onChange={() => model.refresh(query, state.filters)}
            close={() => setArtworkSeries(null)}
          />
        ) : undefined
      }
    />
  );
}
