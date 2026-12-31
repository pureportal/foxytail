import { showDialog } from "./ConfirmDialog";
import { Text } from "./ThemedText";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { FlatList, ScrollView, View, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import type { Movie, MovieReview, ExtraType, MoviePlaybackInput } from "@foxytail/contracts";
import {
  activeFilterCount,
  defaultMovieFilters,
  extraTypes,
  filterValues,
  sortedByMatch,
  titleSortChoices,
  titleSorts,
  Movies as Model,
  type MovieFilters,
  type RelatedTitleFilter,
  type TitleTarget,
} from "@foxytail/features";
import { MediaPoster, usePosterColumns } from "./MediaPoster";
import { LibraryFilter } from "./LibraryFilter";
import { EmptyCatalog } from "./EmptyCatalog";
import { MovieDetail } from "./MovieDetail";
import { CategoryTabs, TitleBrowsing } from "./TitleBrowsing";
import { PageHeading } from "./PageHeading";
import { KeptScreen } from "./KeptScreen";
import { LibraryViewTabs } from "./LibraryViewTabs";
import {
  pageScroll,
  ActionRow,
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
import { ThemedModal } from "./ThemedModal";
import { useLibraries } from "./useLibraries";
import { ArtworkDialog } from "./ArtworkEditor";
import { movieActions } from "./catalogActions";
import { useBack, type ReturnTo } from "./useBack";
import type { BrowsingMemory } from "./browsingMemory";
import { useListMemory } from "./useListMemory";
import { useEndlessList } from "./useEndlessList";
import { usePullToRefresh } from "./usePullToRefresh";
import { useForegroundReturn } from "./useForegroundReturn";
import { gridWindow } from "./gridWindow";

const movieKinds = ["movie"] as const;
const categoryLabels = { standard: "Movies", anime: "Anime", adult: "Adult" } as const;

type Row = { type: "movie"; movie: Movie } | { type: "review"; review: MovieReview };

export function Movies({
  api,
  library,
  admin,
  run,
  play,
  initialMovie,
  returnTo,
  openPerson,
  openFranchise,
  openFranchises,
  focusViewTabs,
  manageLibraries,
  browsingMemory,
}: {
  api: Api;
  library: Model;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (movie: string, input: Omit<MoviePlaybackInput, "capabilities">) => Promise<void>;
  initialMovie?: string | null;
  returnTo?: ReturnTo;
  openPerson: (name: string) => void;
  openFranchise: (id: string, from: TitleTarget) => void;
  openFranchises: () => void;
  focusViewTabs: boolean;
  manageLibraries: () => void;
  browsingMemory: BrowsingMemory;
}) {
  const styles = useStyles();
  const posterColumns = usePosterColumns();
  const model = useMemo(
    () => (initialMovie ? new Model(api) : library),
    [api, initialMovie, library],
  );
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const [query, setQuery] = useState("");
  const [resultFocus, setResultFocus] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [review, setReview] = useState<MovieReview | null>(null);
  const [choices, setChoices] = useState<Movie[]>([]);
  const [artworkMovie, setArtworkMovie] = useState<Movie | null>(null);
  const [movie, setMovie] = useState("");
  const [edition, setEdition] = useState("");
  const [extra, setExtra] = useState<ExtraType | "">("");
  const disabled = state.loading || state.busy;
  const memory = useListMemory<Row>("movies");
  const [loadedModel, setLoadedModel] = useState<Model | null>(null);
  const restored = loadedModel === model;
  const [prepared, setPrepared] = useState(false);
  const libraries = useLibraries(api, movieKinds);
  const [listing, setListing] = useState(0);
  const [opening, setOpening] = useState(initialMovie ?? null);
  const openMovie = (id: string) => {
    setOpening(id);
    void run(() => model.select(id).finally(() => setOpening(null)));
  };
  useForegroundReturn(() => {
    const selected = model.getSnapshot().selected;
    if (selected) void run(() => model.select(selected.movie.id));
  });
  useEffect(() => {
    if (restored) return;
    let disposed = false;
    void run(async () => {
      const filters = await browsingMemory.restore("movies", defaultMovieFilters, titleSorts);
      if (disposed) return;
      setLoadedModel(model);
      const list = Promise.all([model.refresh("", filters), model.loadFacets()]).finally(() =>
        setPrepared(true),
      );
      await Promise.all([
        list,
        initialMovie ? model.select(initialMovie).finally(() => setOpening(null)) : null,
      ]);
    });
    return () => {
      disposed = true;
    };
  }, [model, run, initialMovie, browsingMemory, restored]);
  useEffect(() => {
    if (restored) browsingMemory.remember("movies", { ...state.filters, related: null });
  }, [browsingMemory, restored, state.filters]);
  const closeReview = () => {
    setReviewing(false);
    setReview(null);
  };
  useBack(closeReview, reviewing && !state.selected);
  const apply = (change: Partial<MovieFilters>) =>
    void run(() => model.refresh(query, { ...state.filters, ...change }));
  const browse = (related: RelatedTitleFilter) => {
    setListing((current) => current + 1);
    setQuery("");
    void run(() => model.refresh("", { ...defaultMovieFilters, related }));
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
    Boolean(state.movieCursor) && !reviewing,
    disabled,
    () => void run(() => model.more("movies")),
  );
  const active = activeFilterCount(state.filters);
  const keep = {
    category: state.filters.category,
    sort: state.filters.sort,
    order: state.filters.order,
  };
  const clearFilters = () =>
    void run(() => model.refresh(query, { ...defaultMovieFilters, ...keep }));
  const resetBrowsing = () => {
    setQuery("");
    void run(() =>
      model.refresh("", {
        ...defaultMovieFilters,
        sort: state.filters.sort,
        order: state.filters.order,
      }),
    );
  };
  const detail = state.selected ? (
    <MovieDetail
      api={api}
      admin={admin}
      back={
        returnTo && state.selected.movie.id === initialMovie
          ? returnTo
          : { label: "Back to movies", action: () => model.close() }
      }
      model={model}
      state={state}
      run={run}
      play={play}
      browse={browse}
      openPerson={openPerson}
      tag={tag}
      openFranchise={(id) => openFranchise(id, { type: "movie", id: state.selected!.movie.id })}
    />
  ) : opening ? (
    <Loading label="Loading movie" />
  ) : null;
  const rows: Row[] = reviewing
    ? state.reviews.map((review) => ({ type: "review" as const, review }))
    : state.movies.map((movie) => ({ type: "movie" as const, movie }));
  const columns = reviewing ? 1 : posterColumns;
  const list =
    !prepared || !libraries ? (
      <Loading label="Loading movies" />
    ) : (
      <FlatList
        removeClippedSubviews={!Platform.isTV}
        {...pageScroll}
        {...memory}
        refreshControl={pullRefresh}
        key={columns}
        numColumns={columns}
        {...gridWindow}
        data={rows}
        {...endless}
        keyExtractor={(row) =>
          row.type === "movie" ? `movie:${row.movie.id}` : `review:${row.review.item.id}`
        }
        ListHeaderComponent={
          <>
            {reviewing ? (
              <>
                <View style={styles.row}>
                  <Button preferredFocus icon="back" title="Back to movies" action={closeReview} />
                </View>
                <Text style={styles.heading}>Movie matches</Text>
                {!state.loading && state.reviews.length === 0 && <Text>No movies to match</Text>}
              </>
            ) : (
              <>
                <PageHeading
                  title="Movies"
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
                        disabled={state.busy}
                        change={(category) => apply({ category })}
                      />
                    </>
                  }
                />
                <TitleBrowsing
                  filters={state.filters}
                  facets={state.facets}
                  unit="movie"
                  sorts={titleSortChoices(state.filters, state.query)}
                  matched={sortedByMatch(state.filters, state.query)}
                  active={active}
                  disabled={state.busy}
                  apply={apply}
                  clear={clearFilters}
                  search={
                    <SearchField
                      style={{ flex: 1, minWidth: 200, maxWidth: 480 }}
                      accessibilityLabel="Search movies"
                      placeholder="Titles or tags"
                      value={query}
                      maxLength={200}
                      editable={!state.busy}
                      onChangeText={setQuery}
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
                        label="Refresh movies"
                        disabled={state.busy}
                        action={() => void run(() => model.refresh(query))}
                      />
                      {admin && (
                        <Button
                          title="Matches"
                          label="Review movie matches"
                          disabled={disabled}
                          action={() =>
                            void run(async () => {
                              await model.reviews();
                              setReviewing(true);
                            })
                          }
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
                          kind="movie"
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
            )}
          </>
        }
        ListEmptyComponent={
          reviewing ? undefined : state.loading ? (
            <Loading label="Loading movies" />
          ) : state.failed ? (
            <LoadFailed retry={() => void run(reload)} />
          ) : (
            <EmptyCatalog
              title={state.query || active > 0 ? "No matching movies" : "No movies yet"}
              clear={state.query || active > 0 ? resetBrowsing : undefined}
            />
          )
        }
        renderItem={({ item: row, index }) =>
          row.type === "movie" ? (
            <MediaPoster
              api={api}
              artwork={row.movie.artwork}
              ratings={row.movie.ratings}
              title={row.movie.title}
              meta={[row.movie.year, row.movie.genres[0]].filter(Boolean).join(" · ") || undefined}
              watched={row.movie.watched}
              unavailable={row.movie.availableCount === 0}
              columns={columns}
              open={() => openMovie(row.movie.id)}
              {...(resultFocus && !state.loading && index === 0
                ? { preferredFocus: true, onFocused: () => setResultFocus(false) }
                : {})}
              actions={() =>
                movieActions({
                  admin,
                  run,
                  available: row.movie.availableCount > 0,
                  state: {
                    favorite: row.movie.favorite,
                    watched: row.movie.watched,
                    started: false,
                    setFavorite: (favorite) => model.setFavorite(row.movie.id, favorite),
                    setWatched: (watched) => model.setWatched(row.movie.id, watched),
                  },
                  watchlist: {
                    watchlisted: row.movie.watchlisted,
                    setWatchlisted: (watchlisted) =>
                      model.setWatchlisted(row.movie.id, watchlisted),
                  },
                  open: () => openMovie(row.movie.id),
                  play: () =>
                    void run(() =>
                      play(row.movie.id, {
                        editionId: null,
                        fileId: null,
                        expectedFingerprint: null,
                        resume: true,
                        startPosition: null,
                      }),
                    ),
                  editArtwork: () => setArtworkMovie(row.movie),
                  deleteFiles:
                    row.movie.versionCount > 0
                      ? () =>
                          showDialog(
                            "Delete files?",
                            `All files of ${row.movie.title} will be permanently deleted from disk.`,
                            [
                              { text: "Cancel", style: "cancel" },
                              {
                                text: "Delete",
                                style: "destructive",
                                onPress: () => void run(() => model.deleteFiles(row.movie.id)),
                              },
                            ],
                          )
                      : undefined,
                })
              }
            />
          ) : (
            <View style={styles.item}>
              <Text style={styles.text}>{row.review.item.title}</Text>
              <Button
                title="Match movie"
                disabled={disabled}
                action={() => {
                  setMovie("");
                  setEdition("");
                  setExtra("");
                  void run(async () => {
                    setChoices(await model.movieChoices(row.review.item.libraryId));
                    setReview(row.review);
                  });
                }}
              />
            </View>
          )
        }
        ListFooterComponent={
          <>
            {state.reviewCursor && reviewing && (
              <Button
                title="More reviews"
                disabled={disabled}
                action={() => void run(() => model.more("reviews"))}
              />
            )}
            {artworkMovie && (
              <ArtworkDialog
                api={api}
                kind="movie"
                id={artworkMovie.id}
                title={artworkMovie.title}
                run={run}
                onChange={() => model.refresh(query, state.filters)}
                close={() => setArtworkMovie(null)}
              />
            )}
          </>
        }
      />
    );
  return (
    <>
      <KeptScreen key={listing} active={!detail}>
        {list}
      </KeptScreen>
      {detail}
      {review && (
        <ThemedModal steady title={review.item.title} close={() => setReview(null)}>
          <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled">
            <Text>Movie</Text>
            <View style={styles.row}>
              {choices.map((item, index) => (
                <Button
                  key={item.id}
                  preferredFocus={index === 0}
                  title={item.year ? `${item.title} (${item.year})` : item.title}
                  selected={movie === item.id}
                  disabled={disabled}
                  action={() => setMovie(item.id)}
                />
              ))}
            </View>
            <Text>Type</Text>
            <View style={styles.row}>
              <Button
                title="Feature"
                selected={!extra}
                disabled={disabled}
                action={() => setExtra("")}
              />
              {Object.entries(extraTypes).map(([value, label]) => (
                <Button
                  key={value}
                  title={label}
                  selected={extra === value}
                  disabled={disabled}
                  action={() => setExtra(value as ExtraType)}
                />
              ))}
            </View>
            <Text>Edition</Text>
            <Input
              accessibilityLabel="Edition"
              maxLength={120}
              style={styles.input}
              value={edition}
              editable={!disabled && !extra}
              onChangeText={setEdition}
            />
          </ScrollView>
          <ActionRow>
            <Button
              primary
              title="Save movie match"
              disabled={disabled || !movie}
              action={() =>
                void run(async () => {
                  await model.match(review.item.id, {
                    movieId: movie,
                    edition: extra ? null : edition.trim() || null,
                    extraType: extra || null,
                  });
                  setReview(null);
                })
              }
            />
            <Button title="Cancel match" action={() => setReview(null)} />
          </ActionRow>
        </ThemedModal>
      )}
    </>
  );
}
