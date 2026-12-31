import {
  allPages,
  delete_movie_file,
  delete_movie_files,
  get_movie,
  get_movie_facets,
  list_movie_reviews,
  list_movie_versions,
  list_movies,
  match_movie,
  resolve_movie_playback,
  save_watchlist_entry,
  select_movie_edition,
  type Api,
} from "@foxytail/sdk";
import { withArtwork } from "./artwork.ts";
import { setTitleFavorite, setTitleWatched } from "./title-state.ts";
import type {
  Movie,
  MoviePage,
  MovieDetail,
  MovieVersion,
  MovieVersionPage,
  MoviePlayback,
  MoviePlaybackInput,
  MovieReview,
  MovieMatch,
  ExtraType,
  ArtworkRef,
  MovieFacets,
} from "@foxytail/contracts";
import { defaultMovieFilters, movieFilterQuery, type MovieFilters } from "./title-filters.ts";

type State = {
  movies: Movie[];
  selected: MovieDetail | null;
  versions: MovieVersion[];
  extras: MovieVersion[];
  reviews: MovieReview[];
  query: string;
  filters: MovieFilters;
  facets: MovieFacets;
  edition: string | null;
  movieCursor: string | null;
  versionCursor: string | null;
  extraCursor: string | null;
  reviewCursor: string | null;
  loading: boolean;
  failed: boolean;
  busy: boolean;
};
const empty = (): State => ({
  movies: [],
  selected: null,
  versions: [],
  extras: [],
  reviews: [],
  query: "",
  filters: defaultMovieFilters,
  facets: { tags: [], genres: [], categories: [], years: [], unavailable: false, resolutions: [] },
  edition: null,
  movieCursor: null,
  versionCursor: null,
  extraCursor: null,
  reviewCursor: null,
  loading: false,
  failed: false,
  busy: false,
});

export const extraTypes: Record<ExtraType, string> = {
  trailer: "Trailer",
  featurette: "Featurette",
  deleted_scene: "Deleted scene",
  interview: "Interview",
  behind_the_scenes: "Behind the scenes",
  scene: "Scene",
  sample: "Sample",
  short: "Short",
  other: "Other",
};
export function movieEditionLabel(name: string | null | undefined) {
  return name ?? "Unspecified edition";
}
export function movieVersionLabel(version: MovieVersion) {
  return [
    version.filename,
    version.width && version.height ? `${version.width}×${version.height}` : null,
    version.videoCodec,
  ]
    .filter(Boolean)
    .join(" · ");
}
export function chapterTime(seconds: number) {
  const total = Math.floor(seconds);
  return [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
    .map((value) => String(value).padStart(2, "0"))
    .join(":");
}
export class Movies {
  private state = empty();
  private generation = 0;
  private listGeneration = 0;
  private operation = 0;
  private listeners = new Set<() => void>();
  private api: Api;
  constructor(api: Api) {
    this.api = api.sessionClient();
  }
  getSnapshot = () => this.state;
  updateArtwork(id: string, artwork: ArtworkRef | null) {
    this.publish({
      movies: this.state.movies.map((movie) => withArtwork(movie, id, artwork)),
      selected: this.state.selected
        ? { ...this.state.selected, movie: withArtwork(this.state.selected.movie, id, artwork) }
        : null,
    });
  }
  private patchMovie(id: string, patch: Partial<Movie>) {
    const selected = this.state.selected;
    this.publish({
      movies: this.state.movies.map((movie) => (movie.id === id ? { ...movie, ...patch } : movie)),
      selected:
        selected?.movie.id === id
          ? {
              ...selected,
              movie: { ...selected.movie, ...patch },
              editions:
                patch.watched === undefined
                  ? selected.editions
                  : selected.editions.map((edition) => ({
                      ...edition,
                      watched: patch.watched!,
                      resume: null,
                    })),
            }
          : selected,
    });
  }
  async setFavorite(id: string, favorite: boolean) {
    await setTitleFavorite(this.api, { type: "movie", id }, favorite);
    this.patchMovie(id, { favorite });
  }
  async setWatchlisted(id: string, watchlisted: boolean) {
    await save_watchlist_entry(this.api, { target: { type: "movie", id }, saved: watchlisted });
    this.patchMovie(id, { watchlisted });
  }
  async setWatched(id: string, watched: boolean) {
    await setTitleWatched(this.api, { type: "movie", id }, watched);
    this.patchMovie(id, { watched });
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  private publish(patch: Partial<State>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }
  clear() {
    this.generation++;
    this.listGeneration++;
    this.operation++;
    this.state = empty();
    this.listeners.forEach((listener) => listener());
  }
  close() {
    this.generation++;
    this.operation++;
    this.publish({
      selected: null,
      versions: [],
      extras: [],
      edition: null,
      versionCursor: null,
      extraCursor: null,
      loading: false,
      busy: false,
    });
  }
  private async read(work: (generation: number) => Promise<void>) {
    const generation = this.generation;
    this.publish({ loading: true, failed: false });
    try {
      await work(generation);
    } catch (error) {
      if (generation !== this.generation) return;
      this.publish({ failed: true });
      throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
  private listPath(cursor?: string) {
    const { query, filters } = this.state;
    return `/api/v1/movies?query=${encodeURIComponent(query)}${movieFilterQuery(filters, query)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  }
  movieChoices(library: string) {
    return allPages((query) => list_movies(this.api, { ...query, libraryId: library }));
  }
  async loadFacets() {
    const facets = await get_movie_facets(this.api);
    this.publish({ facets });
  }
  refresh(query = this.state.query, filters = this.state.filters) {
    this.generation++;
    const list = ++this.listGeneration;
    const unchanged =
      query === this.state.query &&
      movieFilterQuery(filters) === movieFilterQuery(this.state.filters);
    this.publish({
      query,
      filters,
      ...(unchanged ? {} : { movies: [], movieCursor: null }),
      selected: null,
      versions: [],
      extras: [],
      edition: null,
      versionCursor: null,
      extraCursor: null,
    });
    return this.read(async () => {
      const page = await this.api.request<MoviePage>(this.listPath());
      if (list === this.listGeneration)
        this.publish({ movies: page.items, movieCursor: page.nextCursor ?? null });
    });
  }
  async select(id: string) {
    this.generation++;
    if (this.state.selected?.movie.id !== id)
      this.publish({
        selected: null,
        versions: [],
        extras: [],
        edition: null,
        versionCursor: null,
        extraCursor: null,
      });
    await this.read(async (generation) => {
      const detail = await get_movie(this.api, { id });
      if (generation !== this.generation) return;
      const [versions, extras] = await Promise.all([
        detail.selectedEditionId
          ? list_movie_versions(this.api, { id }, { editionId: detail.selectedEditionId })
          : Promise.resolve<MovieVersionPage>({ items: [], nextCursor: null }),
        list_movie_versions(this.api, { id }, { extras: true }),
      ]);
      if (generation === this.generation)
        this.publish({
          selected: detail,
          edition: detail.selectedEditionId ?? null,
          versions: versions.items,
          extras: extras.items,
          versionCursor: versions.nextCursor ?? null,
          extraCursor: extras.nextCursor ?? null,
        });
    });
  }
  private async mutation(work: (generation: number) => Promise<void>) {
    if (this.state.busy || this.state.loading) return;
    const generation = this.generation;
    const operation = ++this.operation;
    this.publish({ busy: true });
    try {
      await work(generation);
    } catch (error) {
      if (operation === this.operation) throw error;
    } finally {
      if (operation === this.operation) this.publish({ busy: false });
    }
  }
  edition(id: string) {
    const movie = this.state.selected?.movie.id;
    if (!movie) return Promise.resolve();
    return this.mutation(async (generation) => {
      await select_movie_edition(this.api, { id: movie }, { editionId: id || null });
      if (generation === this.generation) await this.select(movie);
    });
  }
  deleteFile(file: string) {
    const movie = this.state.selected?.movie.id;
    if (!movie) return Promise.resolve();
    return this.mutation(async (generation) => {
      await delete_movie_file(this.api, { id: movie, fileId: file });
      if (generation === this.generation) await this.select(movie);
    });
  }
  deleteFiles(id: string) {
    return this.mutation(async () => {
      await delete_movie_files(this.api, { id });
      this.patchMovie(id, { availableCount: 0, versionCount: 0 });
    });
  }
  async playback(input: () => Promise<MoviePlaybackInput>): Promise<MoviePlayback | null> {
    const movie = this.state.selected?.movie.id;
    if (!movie || this.state.loading || this.state.busy) return null;
    const generation = this.generation;
    try {
      const request = await input();
      if (generation !== this.generation) return null;
      const result = await resolve_movie_playback(this.api, { id: movie }, request);
      return generation === this.generation ? result : null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    }
  }
  more(type: "movies" | "versions" | "extras" | "reviews") {
    const cursor =
      this.state[
        type === "movies"
          ? "movieCursor"
          : type === "versions"
            ? "versionCursor"
            : type === "extras"
              ? "extraCursor"
              : "reviewCursor"
      ];
    if (!cursor || this.state.loading || this.state.busy) return Promise.resolve();
    return this.read(async (generation) => {
      if (type === "movies") {
        const page = await this.api.request<MoviePage>(this.listPath(cursor));
        if (generation !== this.generation) return;
        if (page.nextCursor === cursor)
          throw new Error("The movie list did not advance. Reload it and try again.");
        this.publish({
          movies: [...this.state.movies, ...page.items],
          movieCursor: page.nextCursor ?? null,
        });
      } else if (type === "reviews") {
        const page = await list_movie_reviews(this.api, { cursor });
        if (generation !== this.generation) return;
        if (page.nextCursor === cursor)
          throw new Error("The review list did not advance. Reload it and try again.");
        this.publish({
          reviews: [...this.state.reviews, ...page.items],
          reviewCursor: page.nextCursor ?? null,
        });
      } else {
        const page = await list_movie_versions(
          this.api,
          { id: this.state.selected!.movie.id },
          type === "extras"
            ? { extras: true, cursor }
            : { editionId: this.state.edition ?? undefined, cursor },
        );
        if (generation !== this.generation) return;
        if (page.nextCursor === cursor)
          throw new Error("The version list did not advance. Reload it and try again.");
        if (type === "versions")
          this.publish({
            versions: [...this.state.versions, ...page.items],
            versionCursor: page.nextCursor ?? null,
          });
        else
          this.publish({
            extras: [...this.state.extras, ...page.items],
            extraCursor: page.nextCursor ?? null,
          });
      }
    });
  }
  reviews() {
    return this.read(async (generation) => {
      const page = await list_movie_reviews(this.api);
      if (generation === this.generation)
        this.publish({ reviews: page.items, reviewCursor: page.nextCursor ?? null });
    });
  }
  match(item: string, input: MovieMatch) {
    return this.mutation(async (generation) => {
      await match_movie(this.api, { id: item }, input);
      if (generation !== this.generation) return;
      const refreshGeneration = this.generation + 1;
      await this.refresh();
      if (this.generation === refreshGeneration) await this.reviews();
    });
  }
}
