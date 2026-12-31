import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { Api } from "@foxytail/sdk";
import type { MoviePlaybackResolver } from "./playbackCapabilities";
import type {
  Movie,
  MoviePlaybackInput,
  MovieVersion,
  MovieReview,
  ExtraType,
} from "@foxytail/contracts";
import {
  Movies as Model,
  movieEditionLabel,
  extraTypes,
  activeFilterCount,
  filterValues,
  decades,
  defaultMovieFilters,
  relatedTitleLabels,
  relatedTitleText,
  type RelatedTitleFilter,
  watchStatusLabels,
  type MovieFilters,
} from "@foxytail/features";
import { MediaHero } from "./MediaHero";
import { DropOverlay, useUploadDrop } from "./uploads/UploadsProvider";
import { TitleCast } from "./TitleCast";
import { LibraryViewTabs } from "./franchises/LibraryViewTabs";
import { TitleFranchises } from "./franchises/TitleFranchises";
import { MetadataEditor } from "./MetadataEditor";
import { CategoryTabs, LibraryFilter, ManageLibrariesButton, useLibraries } from "./CategoryTabs";
import { ArtworkDialog } from "./ArtworkDialog";
import { movieActions, type ArtworkTarget } from "./catalogActions";
import { MediaPoster } from "./MediaPoster";
import { MovieVersions } from "./MovieVersions";
import { MovieMetadataLinks } from "./MovieMetadataLinks";
import { MovieVersionRequest, useMovieVersionSource } from "./MovieVersionRequest";
import { useCatalogFocus } from "./useCatalogFocus";
import { PageSpinner, SectionSpinner, Spinner } from "./Spinner";
import { InfiniteScroll } from "./InfiniteScroll";
import { AddCatalogTitle } from "./AddCatalogTitle";
import { Icon } from "./Icon";
import { LoadFailed } from "./LoadFailed";
import { TitleStateButtons } from "./TitleStateButtons";
import { RememberedLanguages } from "./RememberedLanguages";
import { Modal } from "./Modal";
import { useConfirm } from "./Confirmation";
import { FilterSelect, FilterToggle, ResolutionFilter, TitleFilters } from "./TitleFilters";
import { MultiValueFilter } from "./MultiValueFilter";
import { QuickFilters, RefinementFilters, titleSortMenu } from "./RefinementFilters";
import { MediaGridSkeleton } from "./MediaGridSkeleton";
import { ResolutionPicker } from "./ResolutionPicker";
import { DownloadButton } from "./offline/DownloadButton";
import { KeyCrew, TitleAbout, TitleFacts, TitleTagline, TrailerLink } from "./TitleDetails";
import { movieFilters, movieSearch, searchQuery, type ReturnTo } from "./routes";

type MovieRoute = { detail: string | null; search: string };

const movieKinds = ["movie"] as const;

export function Movies({
  api,
  admin,
  run,
  play,
  route,
  onRoute,
  back,
  playbackOpen,
  manage,
  openFranchise,
  playFranchise,
  openFranchises,
  openPerson,
}: {
  api: Api;
  admin: boolean;
  run: (work: () => Promise<void>) => Promise<void>;
  play: (
    movie: string,
    input: Omit<MoviePlaybackInput, "capabilities">,
    resolve?: MoviePlaybackResolver,
  ) => Promise<void>;
  route: MovieRoute;
  onRoute: (route: MovieRoute, replace?: boolean) => void;
  back: ReturnTo;
  playbackOpen: boolean;
  manage: (page: string) => void;
  openFranchise: (id: string) => void;
  playFranchise: (id: string) => void;
  openFranchises: () => void;
  openPerson: (name: string) => void;
}) {
  const model = useMemo(() => new Model(api), [api]);
  const confirm = useConfirm();
  const state = useSyncExternalStore(model.subscribe, model.getSnapshot);
  const focus = useCatalogFocus(state.selected?.movie.id);
  const routeQuery = searchQuery(route.search);
  const filters = useMemo(() => movieFilters(route.search), [route.search]);
  const listKey = movieSearch(routeQuery, filters);
  const [query, setQuery] = useState(routeQuery);
  const loaded = useRef<string | null>(null);
  const opening = useRef<string | null>(null);
  const [review, setReview] = useState<MovieReview | null>(null);
  const [filesOpen, setFilesOpen] = useState(false);
  const [artworkTarget, setArtworkTarget] = useState<ArtworkTarget | null>(null);
  const [editing, setEditing] = useState(false);
  const [choices, setChoices] = useState<Movie[]>([]);
  const [movie, setMovie] = useState("");
  const [edition, setEdition] = useState("");
  const [extra, setExtra] = useState<ExtraType | "">("");
  const [resolution, setResolution] = useState<number | null>(null);
  const playbackTrigger = useRef<HTMLElement | null>(null);
  const wasPlaying = useRef(false);
  const [prepared, setPrepared] = useState(false);
  const libraries = useLibraries(api, movieKinds);
  const disabled = state.loading || state.busy;
  useEffect(() => {
    void run(() => model.loadFacets()).then(() => setPrepared(true));
  }, [model, run]);
  useEffect(() => {
    let disposed = false;
    const detail = route.detail;
    const selected = model.getSnapshot().selected?.movie.id;
    const reload = loaded.current !== listKey;
    if (!reload && !detail) {
      if (selected || opening.current) {
        opening.current = null;
        model.close();
      }
      return;
    }
    if (!reload && selected === detail) return;
    void run(async () => {
      const list = reload
        ? model.refresh(routeQuery, filters).then(() => {
            if (!disposed) loaded.current = listKey;
          })
        : null;
      if (detail && model.getSnapshot().selected?.movie.id !== detail) {
        opening.current = detail;
        try {
          await model.select(detail);
        } catch (error) {
          await Promise.allSettled([list]);
          if (!disposed) onRoute({ detail: null, search: route.search }, true);
          throw error;
        }
      }
      await list;
    });
    return () => {
      disposed = true;
    };
  }, [model, run, listKey, route.detail]);
  useEffect(() => {
    setQuery((current) => (current.trim() === routeQuery ? current : routeQuery));
  }, [routeQuery]);
  useEffect(() => {
    if (query.trim() === routeQuery) return;
    const timer = setTimeout(
      () => onRoute({ detail: null, search: movieSearch(query, filters) }, true),
      300,
    );
    return () => clearTimeout(timer);
  }, [query, listKey]);
  const applyFilters = (change: Partial<MovieFilters>) =>
    onRoute({ detail: null, search: movieSearch(query, { ...filters, ...change }) }, true);
  const browseRelated = (related: RelatedTitleFilter) => {
    setQuery("");
    onRoute({ detail: null, search: movieSearch("", { ...defaultMovieFilters, related }) });
    window.scrollTo({ top: 0 });
  };
  const filtered = Boolean(routeQuery) || activeFilterCount(filters) > 0;
  const selectedTitle = state.selected?.movie.title;
  const selectedMovie = state.selected?.movie.id ?? null;
  const versionSource = useMovieVersionSource(api, admin ? selectedMovie : null, run);
  const reloadMovie = useCallback(() => {
    const current = model.getSnapshot().selected;
    if (current) void run(() => model.select(current.movie.id));
  }, [model, run]);
  const dropping = useUploadDrop(
    selectedMovie ? { type: "movie", movieId: selectedMovie } : null,
    selectedTitle ?? "",
    reloadMovie,
  );
  useEffect(() => {
    if (!selectedTitle) return;
    document.title = `${selectedTitle} · Foxytail`;
    return () => {
      document.title = "Movies · Foxytail";
    };
  }, [selectedTitle]);
  useEffect(() => {
    if (!playbackOpen && model.getSnapshot().selected)
      void run(() => model.select(model.getSnapshot().selected!.movie.id));
  }, [playbackOpen, model, run]);
  useEffect(() => {
    if (playbackOpen) wasPlaying.current = true;
    else if (wasPlaying.current && !model.getSnapshot().loading) {
      wasPlaying.current = false;
      if (playbackTrigger.current?.isConnected) playbackTrigger.current.focus();
    }
  }, [playbackOpen, state.loading, model]);
  const selectedEdition = state.selected?.editions.find((item) => item.id === state.edition);
  const resolutions = selectedEdition?.resolutions ?? [];
  const chosenResolution =
    resolution !== null && resolutions.includes(resolution) ? resolution : (resolutions[0] ?? null);
  const editionVersions = state.versions.filter(
    (version) => !version.extraType && version.editionId === state.edition && version.available,
  );
  const offlineVersion =
    editionVersions.find((version) => version.resolution === chosenResolution) ??
    editionVersions[0];
  const start = (version?: MovieVersion, resume = true, position?: number) => {
    const movie = state.selected?.movie.id;
    if (!movie || state.loading || state.busy) return Promise.resolve();
    playbackTrigger.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    return play(
      movie,
      {
        editionId: version?.extraType ? null : state.edition,
        fileId: version?.fileId ?? null,
        expectedFingerprint: version?.fingerprint ?? null,
        resolution: !version && resolutions.length > 1 ? chosenResolution : null,
        resume,
        startPosition: position ?? null,
      },
      (request) => model.playback(request),
    );
  };
  const mainItem = state.versions.find((version) => !version.extraType)?.item;
  const metadata = state.selected?.metadata;
  const details = state.selected?.details;
  const overview =
    typeof metadata?.overview === "string" ? metadata.overview : (details?.overview ?? "");
  const genres = Array.isArray(metadata?.genres)
    ? metadata.genres.filter((genre): genre is string => typeof genre === "string")
    : (details?.genres ?? []);
  const deleteFile = async (version: MovieVersion) => {
    if (
      !(await confirm(`${version.filename} will be permanently deleted from disk.`, "Delete file"))
    )
      return;
    await run(() => model.deleteFile(version.fileId));
  };
  const deleteFiles = async (movie: Movie) => {
    if (
      !(await confirm(
        `All files of ${movie.title} will be permanently deleted from disk.`,
        "Delete files",
      ))
    )
      return;
    await run(() => model.deleteFiles(movie.id));
  };
  const versions = (rows: MovieVersion[]) => (
    <MovieVersions
      rows={rows}
      disabled={disabled}
      resume={(id) =>
        Boolean(state.selected?.editions.find((item) => item.id === id)?.resume?.position)
      }
      play={(version, resume, position) => void run(() => start(version, resume, position))}
      onDelete={admin ? (version) => void deleteFile(version) : undefined}
    />
  );
  return (
    <section className="media-catalog" aria-label="Movie library" aria-busy={state.loading}>
      {!state.selected && route.detail ? (
        <PageSpinner label="Loading movie" />
      ) : state.selected ? (
        <>
          <div className="detail-navigation">
            <button className="media-back button-with-icon" onClick={back.action}>
              <Icon name="back" />
              {back.label}
            </button>
            {admin && (
              <button
                type="button"
                className="button-with-icon"
                disabled={!mainItem}
                onClick={() => setEditing(true)}
              >
                <Icon name="edit" />
                Edit
              </button>
            )}
          </div>
          {editing && mainItem && (
            <MetadataEditor
              api={api}
              item={mainItem}
              run={run}
              error=""
              artwork={{ kind: "movie", id: state.selected.movie.id }}
              links={
                <MovieMetadataLinks
                  api={api}
                  id={state.selected.movie.id}
                  run={run}
                  onRefresh={() => model.select(state.selected!.movie.id)}
                />
              }
              onArtworkChange={async (artwork) =>
                model.updateArtwork(state.selected!.movie.id, artwork)
              }
              onSaved={() => model.select(state.selected!.movie.id)}
              onClose={() => setEditing(false)}
            />
          )}
          <DropOverlay visible={dropping} title={state.selected.movie.title} />
          <MediaHero api={api} artwork={state.selected.movie.artwork}>
            <h1 ref={focus.heading} tabIndex={-1}>
              {state.selected.movie.title}
            </h1>
            <TitleFacts
              details={details}
              year={state.selected.movie.year}
              genres={genres}
              ending={{ duration: offlineVersion?.duration, resume: selectedEdition?.resume }}
            >
              <span className={state.selected.movie.watched ? undefined : "invisible"}>
                Watched
              </span>
            </TitleFacts>
            <TitleTagline details={details} />
            {overview && <p className="media-overview">{overview}</p>}
            <KeyCrew details={details} onPerson={openPerson} />
            {state.selected.movie.availableCount === 0 && (
              <p className="media-availability">Not on disk</p>
            )}
            {state.selected.editions.length > 0 && (
              <div className="media-playback">
                {state.selected.editions.length > 1 && (
                  <label>
                    Edition
                    <select
                      value={state.edition ?? ""}
                      disabled={disabled}
                      onChange={(event) => void run(() => model.edition(event.target.value))}
                    >
                      {state.selected.editions.map((item) => (
                        <option key={item.id} value={item.id}>
                          {movieEditionLabel(item.name)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {resolutions.length > 1 && chosenResolution !== null && (
                  <ResolutionPicker
                    resolutions={resolutions}
                    value={chosenResolution}
                    disabled={disabled}
                    onChange={setResolution}
                  />
                )}
                <button
                  className="primary button-with-icon media-primary-action"
                  disabled={disabled || !selectedEdition?.availableCount}
                  onClick={() => void run(() => start())}
                >
                  {state.busy ? <Spinner /> : <Icon name="play" filled />}
                  {selectedEdition?.resume?.position ? "Resume movie" : "Play movie"}
                </button>
                {offlineVersion && !state.selected.movie.protected && (
                  <DownloadButton
                    items={[offlineVersion.item.id]}
                    fileId={offlineVersion.fileId}
                    title={state.selected.movie.title}
                    compact
                  />
                )}
                <TitleStateButtons
                  type="movie"
                  favorite={state.selected.movie.favorite}
                  watched={state.selected.movie.watched}
                  started={state.selected.editions.some((edition) =>
                    Boolean(edition.resume?.position),
                  )}
                  disabled={disabled}
                  onFavorite={(favorite) =>
                    void run(() => model.setFavorite(state.selected!.movie.id, favorite))
                  }
                  onWatched={(watched) =>
                    void run(() => model.setWatched(state.selected!.movie.id, watched))
                  }
                  watchlisted={state.selected.movie.watchlisted}
                  onWatchlisted={(watchlisted) =>
                    void run(() => model.setWatchlisted(state.selected!.movie.id, watchlisted))
                  }
                />
                <TrailerLink details={details} />
              </div>
            )}
            <RememberedLanguages
              api={api}
              title={{ kind: "movie", id: state.selected.movie.id }}
              onError={(error) => void run(() => Promise.reject(error))}
            />
          </MediaHero>
          <TitleCast api={api} details={details} onPerson={openPerson} />
          <TitleFranchises
            api={api}
            run={run}
            filter={{ movieId: state.selected.movie.id }}
            onOpen={openFranchise}
            onPlay={playFranchise}
          >
            {versionSource !== undefined && (
              <>
                {state.versions.length > 0 && (
                  <section className="title-section" aria-labelledby="movie-versions">
                    <h2 id="movie-versions">{state.versions.length > 1 ? "Versions" : "File"}</h2>
                    {versions(state.versions)}
                    {versionSource && (
                      <MovieVersionRequest
                        api={api}
                        movie={state.selected.movie}
                        source={versionSource}
                        resolutions={state.selected.editions.flatMap((item) => item.resolutions)}
                      />
                    )}
                    {state.versionCursor && (
                      <button
                        disabled={disabled}
                        onClick={() => void run(() => model.more("versions"))}
                      >
                        More versions
                      </button>
                    )}
                  </section>
                )}
                {state.selected.extraCount > 0 && (
                  <section className="title-section" aria-labelledby="movie-extras">
                    <h2 id="movie-extras">Extras</h2>
                    {versions(state.extras)}
                    {state.extraCursor && (
                      <button
                        disabled={disabled}
                        onClick={() => void run(() => model.more("extras"))}
                      >
                        More extras
                      </button>
                    )}
                  </section>
                )}
                <TitleAbout
                  details={details}
                  onBrowse={browseRelated}
                  onPerson={openPerson}
                  selectedTags={filters.tags}
                  onTag={(tag) => {
                    setQuery("");
                    onRoute({
                      detail: null,
                      search: movieSearch("", {
                        ...filters,
                        tags: filterValues([...filters.tags, tag]),
                      }),
                    });
                    window.scrollTo({ top: 0 });
                  }}
                />
              </>
            )}
          </TitleFranchises>
        </>
      ) : !prepared || !libraries ? (
        <PageSpinner label="Loading movies" />
      ) : (
        <>
          <div className="page-heading">
            <h1>Movies</h1>
            <LibraryViewTabs
              media="movies"
              franchises={false}
              onLibrary={() => window.scrollTo({ top: 0 })}
              onFranchises={openFranchises}
            />
            <CategoryTabs
              label="Movie categories"
              categories={state.facets.categories}
              labels={{ standard: "Movies", anime: "Anime", adult: "Adult" }}
              value={filters.category}
              onChange={(category) => applyFilters({ category })}
            />
            {admin && (
              <div className="actions">
                <ManageLibrariesButton
                  api={api}
                  kinds={movieKinds}
                  library={filters.library}
                  management={{ admin, run, manage }}
                  actions={[
                    {
                      label: "Review movie matches",
                      icon: "review",
                      onSelect: () => {
                        setFilesOpen(true);
                        void run(() => model.reviews());
                      },
                    },
                    "separator",
                  ]}
                />
                <AddCatalogTitle
                  api={api}
                  kind="movie"
                  onAdded={async () => {
                    await model.refresh();
                    await model.loadFacets();
                  }}
                />
              </div>
            )}
          </div>
          <TitleFilters
            label="Movies"
            searchLabel="Search movies"
            placeholder="Titles or tags"
            query={query}
            onQuery={setQuery}
            onSearch={() => onRoute({ detail: null, search: movieSearch(query, filters) }, true)}
            sort={titleSortMenu(filters, routeQuery, applyFilters)}
            active={activeFilterCount(filters)}
            selections={
              filters.related
                ? [
                    {
                      kind: relatedTitleLabels[filters.related.field].toLowerCase(),
                      value: filters.related.value,
                      icon: "movies" as const,
                      label: `${relatedTitleLabels[filters.related.field]}: ${relatedTitleText(filters.related)}`,
                      onRemove: () => applyFilters({ related: null }),
                    },
                  ]
                : []
            }
            onClear={() =>
              applyFilters({
                ...defaultMovieFilters,
                category: filters.category,
                sort: filters.sort,
                order: filters.order,
              })
            }
            quick={
              <QuickFilters
                filters={filters}
                fourK={state.facets.resolutions.includes(2160)}
                apply={applyFilters}
              />
            }
          >
            <MultiValueFilter
              label="Genres"
              values={filters.genres}
              options={state.facets.genres}
              onChange={(genres) => applyFilters({ genres })}
              noun="genre"
            />
            {state.facets.years.length > 0 && (
              <FilterSelect
                label="Decade"
                value={filters.decade === null ? "" : String(filters.decade)}
                options={[
                  ["", "All years"],
                  ...decades(
                    filters.decade === null
                      ? state.facets.years
                      : [...state.facets.years, filters.decade],
                  ).map((decade) => [String(decade), `${decade}s`] as const),
                ]}
                onChange={(decade) => applyFilters({ decade: decade ? Number(decade) : null })}
              />
            )}
            <FilterSelect
              label="Status"
              value={filters.status}
              options={[["", "Any status"], ...Object.entries(watchStatusLabels)]}
              quick={["unwatched"]}
              onChange={(status) => applyFilters({ status: status as MovieFilters["status"] })}
            />
            <LibraryFilter
              libraries={libraries}
              value={filters.library}
              onChange={(library) => applyFilters({ library })}
            />
            <RefinementFilters
              filters={filters}
              genres={state.facets.genres}
              unit="movie"
              apply={applyFilters}
            >
              <MultiValueFilter
                label="Tags"
                values={filters.tags}
                options={state.facets.tags}
                onChange={(tags) => applyFilters({ tags })}
                noun="tag"
                icon="tag"
                allowCustom
              />
              <ResolutionFilter
                available={state.facets.resolutions}
                value={filters.resolution}
                onChange={(resolution) => applyFilters({ resolution })}
              />
              {(state.facets.unavailable || filters.available) && (
                <FilterToggle
                  label="On disk"
                  pressed={filters.available}
                  onChange={(available) => applyFilters({ available })}
                />
              )}
            </RefinementFilters>
          </TitleFilters>
          {state.loading && (
            <p role="status" className="sr-only">
              Loading movies
            </p>
          )}
          {state.loading && state.movies.length === 0 ? (
            <MediaGridSkeleton />
          ) : (
            <ul ref={focus.list} className="media-grid" aria-label="Movies">
              {state.movies.map((movie) => (
                <MediaPoster
                  key={movie.id}
                  api={api}
                  id={movie.id}
                  title={movie.title}
                  label={`${movie.title}${movie.year ? ` (${movie.year})` : ""}`}
                  artwork={movie.artwork}
                  ratings={movie.ratings}
                  disabled={state.busy}
                  watched={movie.watched}
                  unavailable={movie.availableCount === 0}
                  onOpen={() => onRoute({ detail: movie.id, search: route.search })}
                  actions={() =>
                    movieActions({
                      admin,
                      run,
                      available: movie.availableCount > 0,
                      state: {
                        favorite: movie.favorite,
                        watched: movie.watched,
                        started: false,
                        setFavorite: (favorite) => model.setFavorite(movie.id, favorite),
                        setWatched: (watched) => model.setWatched(movie.id, watched),
                      },
                      watchlist: {
                        watchlisted: movie.watchlisted,
                        setWatchlisted: (watchlisted) =>
                          model.setWatchlisted(movie.id, watchlisted),
                      },
                      open: () => onRoute({ detail: movie.id, search: route.search }),
                      play: () => void run(() => play(movie.id, { resume: true })),
                      editArtwork: () =>
                        setArtworkTarget({ kind: "movie", id: movie.id, title: movie.title }),
                      deleteFiles:
                        movie.versionCount > 0 ? () => void deleteFiles(movie) : undefined,
                    })
                  }
                >
                  {(movie.year || movie.genres[0]) && (
                    <span>{[movie.year, movie.genres[0]].filter(Boolean).join(" · ")}</span>
                  )}
                  {movie.availableCount === 0 && <span>Not on disk</span>}
                  {movie.watched && <span className="sr-only">Watched</span>}
                </MediaPoster>
              ))}
            </ul>
          )}
          {!state.loading && state.movies.length === 0 && state.failed && (
            <LoadFailed
              retry={() =>
                void run(async () => {
                  await Promise.all([model.refresh(), model.loadFacets()]);
                })
              }
            />
          )}
          {!state.loading && state.movies.length === 0 && !state.failed && (
            <div className="empty-state">
              <h2>{filtered ? "No matching movies" : "No movies yet"}</h2>
              {filtered ? (
                <button
                  onClick={() => {
                    setQuery("");
                    onRoute(
                      {
                        detail: null,
                        search: movieSearch("", {
                          ...defaultMovieFilters,
                          sort: filters.sort,
                          order: filters.order,
                        }),
                      },
                      true,
                    );
                  }}
                >
                  Clear filters
                </button>
              ) : (
                <p>Add movies to a library in Settings.</p>
              )}
            </div>
          )}
          {artworkTarget && (
            <ArtworkDialog
              api={api}
              target={artworkTarget}
              run={run}
              onClose={() => setArtworkTarget(null)}
              onChange={async () => {
                await model.refresh();
              }}
            />
          )}
          {state.movieCursor && !filesOpen && !review && (
            <InfiniteScroll
              cursor={state.movieCursor}
              loading={disabled}
              label="Loading more movies"
              onMore={() => void run(() => model.more("movies"))}
            />
          )}
          {admin && filesOpen && !review && (
            <Modal
              title="Review movie matches"
              busy={disabled}
              steady
              onClose={() => setFilesOpen(false)}
            >
              {state.loading && state.reviews.length === 0 && (
                <SectionSpinner label="Loading movie matches" />
              )}
              {!state.loading && state.reviews.length === 0 && <p>No files need matching.</p>}
              {state.reviews.length > 0 && (
                <ul className="rows" aria-label="Movie match reviews">
                  {state.reviews.map((item) => (
                    <li key={item.item.id}>
                      <span>{item.item.title}</span>
                      <button
                        disabled={disabled}
                        onClick={() => {
                          setReview(item);
                          setMovie("");
                          setEdition("");
                          setExtra("");
                          setChoices([]);
                          void run(async () =>
                            setChoices(await model.movieChoices(item.item.libraryId)),
                          );
                        }}
                      >
                        Match movie
                      </button>
                    </li>
                  ))}
                </ul>
              )}
              {state.reviewCursor && (
                <button disabled={disabled} onClick={() => void run(() => model.more("reviews"))}>
                  {disabled && <Spinner />}
                  More reviews
                </button>
              )}
            </Modal>
          )}
          {review && (
            <Modal
              title={`Match ${review.item.title}`}
              busy={disabled}
              dirty={Boolean(movie || edition || extra)}
              onClose={() => setReview(null)}
            >
              <form
                aria-label="Match movie"
                onSubmit={(event) => {
                  event.preventDefault();
                  void run(async () => {
                    await model.match(review.item.id, {
                      movieId: movie,
                      edition: extra ? null : edition.trim() || null,
                      extraType: extra || null,
                    });
                    setReview(null);
                  });
                }}
              >
                <label>
                  Movie
                  <select
                    required
                    value={movie}
                    disabled={disabled}
                    onChange={(event) => setMovie(event.target.value)}
                  >
                    <option value="">Choose movie</option>
                    {choices.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.title}
                        {item.year ? ` (${item.year})` : ""}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Type
                  <select
                    value={extra}
                    disabled={disabled}
                    onChange={(event) => setExtra(event.target.value as ExtraType | "")}
                  >
                    <option value="">Feature</option>
                    {Object.entries(extraTypes).map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Edition
                  <input
                    maxLength={120}
                    value={extra ? "" : edition}
                    disabled={disabled || extra !== ""}
                    onChange={(event) => setEdition(event.target.value)}
                  />
                </label>
                <button disabled={disabled || !movie}>Save movie match</button>
                <button type="button" onClick={() => setReview(null)}>
                  Cancel match
                </button>
              </form>
            </Modal>
          )}
        </>
      )}
    </section>
  );
}
