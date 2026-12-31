import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Item, TelevisionReviewPage, TelevisionSeries } from "@foxytail/contracts";
import {
  activeFilterCount,
  TelevisionLibrary,
  defaultSeriesFilters,
  filterValues,
  seriesCardMeta,
  sortedByMatch,
  titleSortChoices,
  titleSorts,
  type RelatedTitleFilter,
  type SeriesFilters,
  type VideoQueue,
  type VideoQueueStart,
  type TitleTarget,
} from "@foxytail/features";
import { ArtworkDialog } from "./ArtworkEditor";
import { seriesActions } from "./catalogActions";
import {
  pageScroll,
  Button,
  IconButton,
  Input,
  SearchField,
  useStyles,
  LoadFailed,
  Loading,
} from "./controls";
import { AddCatalogTitle } from "./AddCatalogTitle";
import { ManageLibraries } from "./ManageLibraries";
import { EmptyCatalog } from "./EmptyCatalog";
import { KeptScreen } from "./KeptScreen";
import { LibraryFilter } from "./LibraryFilter";
import { MediaPoster, usePosterColumns } from "./MediaPoster";
import { SeriesDetail } from "./SeriesDetail";
import { TelevisionEditor } from "./TelevisionEditor";
import { CategoryTabs, TitleBrowsing } from "./TitleBrowsing";
import { PageHeading } from "./PageHeading";
import { LibraryViewTabs } from "./LibraryViewTabs";
import { useBack, type ReturnTo } from "./useBack";
import type { BrowsingMemory } from "./browsingMemory";
import { useLibraries } from "./useLibraries";
import { useListMemory } from "./useListMemory";
import { useEndlessList } from "./useEndlessList";
import { usePullToRefresh } from "./usePullToRefresh";
import { gridWindow } from "./gridWindow";

const seriesKinds = ["series", "anime"] as const;
const categoryLabels = { standard: "Series", anime: "Anime", adult: "Adult" } as const;

export function Television({
  api,
  library,
  admin,
  child,
  run,
  play,
  queue,
  playNext,
  initialSeries,
  returnTo,
  openPerson,
  openFranchise,
  openFranchises,
  focusViewTabs,
  manageLibraries,
  browsingMemory,
}: {
  api: Api;
  library: TelevisionLibrary;
  admin: boolean;
  child: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (item: Item) => Promise<void>;
  queue: VideoQueue;
  playNext: (series?: string, from?: VideoQueueStart) => Promise<void>;
  initialSeries?: string | null;
  returnTo?: ReturnTo;
  openPerson: (name: string) => void;
  openFranchise: (id: string, from: TitleTarget) => void;
  openFranchises: () => void;
  focusViewTabs: boolean;
  manageLibraries: () => void;
  browsingMemory: BrowsingMemory;
}) {
  const styles = useStyles();
  const columns = usePosterColumns();
  const [editingCatalog, setEditingCatalog] = useState(false);
  const model = useMemo(
    () => (initialSeries ? new TelevisionLibrary(api, admin) : library),
    [api, admin, initialSeries, library],
  );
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
  const [loadedModel, setLoadedModel] = useState<TelevisionLibrary | null>(null);
  const restored = loadedModel === model;
  const [prepared, setPrepared] = useState(false);
  const libraries = useLibraries(api, seriesKinds);
  const [listing, setListing] = useState(0);
  const [opening, setOpening] = useState(initialSeries ?? null);
  useEffect(() => {
    if (restored) return;
    let disposed = false;
    void run(async () => {
      const filters = await browsingMemory.restore("series", defaultSeriesFilters, titleSorts);
      if (disposed) return;
      setLoadedModel(model);
      const list = Promise.all([model.refresh("", filters), model.loadFacets()]).finally(() =>
        setPrepared(true),
      );
      await Promise.all([
        list,
        initialSeries ? model.select(initialSeries).finally(() => setOpening(null)) : null,
      ]);
    });
    return () => {
      disposed = true;
    };
  }, [model, run, initialSeries, browsingMemory, restored]);
  useEffect(() => {
    if (restored) browsingMemory.remember("series", { ...state.filters, related: null });
  }, [browsingMemory, restored, state.filters]);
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
    setListing((current) => current + 1);
    setQuery("");
    void run(() => model.refresh("", { ...defaultSeriesFilters, related }));
  };
  const tag = (value: string) => {
    setListing((current) => current + 1);
    setQuery("");
    void run(() =>
      model.refresh("", {
        ...state.filters,
        tags: filterValues([...state.filters.tags, value]),
      }),
    );
  };
  const reload = async () => {
    await Promise.all([model.refresh(query, state.filters), model.loadFacets()]);
  };
  const pullRefresh = usePullToRefresh(run, reload);
  const endless = useEndlessList(
    Boolean(state.seriesCursor) && !filesOpen,
    state.loading,
    () => void run(() => model.moreSeries()),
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
  const detail =
    state.selected && editingCatalog ? (
      <TelevisionEditor model={model} run={run} close={() => setEditingCatalog(false)} />
    ) : state.selected ? (
      <SeriesDetail
        api={api}
        admin={admin}
        child={child}
        back={back}
        model={model}
        state={state}
        run={run}
        play={play}
        playback={playback}
        playNext={playNext}
        browse={browse}
        openPerson={openPerson}
        tag={tag}
        editCatalog={() => setEditingCatalog(true)}
        openFranchise={(id) => openFranchise(id, { type: "series", id: state.selected!.series.id })}
      />
    ) : opening ? (
      <Loading label="Loading series" />
    ) : null;
  const list =
    !prepared || !libraries ? (
      <Loading label="Loading series" />
    ) : (
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        {...pageScroll}
        {...memory}
        refreshControl={pullRefresh}
        key={columns}
        numColumns={columns}
        {...gridWindow}
        data={filesOpen ? [] : state.series}
        keyExtractor={(series) => series.id}
        {...endless}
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
                sorts={titleSortChoices(state.filters, state.query)}
                matched={sortedByMatch(state.filters, state.query)}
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
                        libraries={libraries}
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
                    libraries={libraries}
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
          ) : state.failed ? (
            <LoadFailed retry={() => void run(reload)} />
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
            columns={columns}
            meta={seriesCardMeta(item)}
            watched={item.episodeCount > 0 && item.watchedCount === item.episodeCount}
            progress={item.episodeCount > 0 ? item.watchedCount / item.episodeCount : 0}
            unavailable={item.availableCount === 0}
            open={() => {
              setReview(null);
              openSeries(item.id);
            }}
            {...(resultFocus && !state.loading && index === 0
              ? { preferredFocus: true, onFocused: () => setResultFocus(false) }
              : {})}
            actions={() =>
              seriesActions({
                admin,
                run,
                available: item.availableCount > 0,
                state: {
                  favorite: item.favorite,
                  watched: item.episodeCount > 0 && item.watchedCount === item.episodeCount,
                  started: item.watchedCount > 0,
                  setFavorite: (favorite) => model.setFavorite(item.id, favorite),
                  setWatched: (watched) => model.setWatched(item.id, watched),
                },
                watchlist: {
                  watchlisted: item.watchlisted,
                  setWatchlisted: (watchlisted) => model.setWatchlisted(item.id, watchlisted),
                },
                open: () => openSeries(item.id),
                playNext: () => void run(() => playNext(item.id)),
                shuffle: () => void run(() => playNext(item.id, { shuffle: true })),
                editArtwork: () => setArtworkSeries(item),
              })
            }
          />
        )}
        ListFooterComponent={
          filesOpen ? (
            <>
              {state.reviews.length === 0 && (
                <Text style={styles.text}>
                  {state.loading ? "Loading unmatched files" : "No files need matching."}
                </Text>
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
                        entry.libraryId === review.item.libraryId &&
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
                  <Text style={styles.text}>Series title</Text>
                  <Input
                    style={styles.input}
                    accessibilityLabel="Series title"
                    value={title}
                    editable={!series}
                    onChangeText={setTitle}
                    maxLength={300}
                  />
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
                          seriesId: series || null,
                          seriesTitle: series ? null : title,
                          season: season === "" ? null : Number(season),
                          episodeNumbers: numbers(episodes),
                          absoluteEpisodeNumbers: numbers(absolute),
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
  return (
    <>
      <KeptScreen key={listing} active={!detail}>
        {list}
      </KeptScreen>
      {detail}
    </>
  );
}
