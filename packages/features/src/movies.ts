import { watchlist_save, type Api } from "@foxytail/sdk";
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
  MovieReviewPage,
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
    version.video_codec,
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
    await watchlist_save(this.api, { target: { type: "movie", id }, saved: watchlisted });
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
    this.publish({ loading: true });
    try {
      await work(generation);
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
  private listPath(cursor?: string) {
    const { query, filters } = this.state;
    return `/api/v1/movies?query=${encodeURIComponent(query)}${movieFilterQuery(filters)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  }
  async movieChoices(library: string) {
    const page = await this.api.request<MoviePage>(
      `/api/v1/movies?query=&library_id=${encodeURIComponent(library)}&limit=200`,
    );
    return page.items;
  }
  async loadFacets() {
    const facets = await this.api.request<MovieFacets>("/api/v1/movies/facets");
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
        this.publish({ movies: page.items, movieCursor: page.next_cursor ?? null });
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
      const detail = await this.api.request<MovieDetail>(
        `/api/v1/movies/${encodeURIComponent(id)}`,
      );
      if (generation !== this.generation) return;
      this.publish({ selected: detail, edition: detail.selected_edition_id ?? null });
      const [versions, extras] = await Promise.all([
        detail.selected_edition_id
          ? this.api.request<MovieVersionPage>(
              `/api/v1/movies/${id}/versions?edition_id=${detail.selected_edition_id}`,
            )
          : Promise.resolve({ items: [], next_cursor: null }),
        this.api.request<MovieVersionPage>(`/api/v1/movies/${id}/versions?extras=true`),
      ]);
      if (generation === this.generation)
        this.publish({
          versions: versions.items,
          extras: extras.items,
          versionCursor: versions.next_cursor ?? null,
          extraCursor: extras.next_cursor ?? null,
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
      await this.api.request(`/api/v1/movies/${movie}/edition`, "PUT", { edition_id: id || null });
      if (generation === this.generation) await this.select(movie);
    });
  }
  deleteFile(file: string) {
    const movie = this.state.selected?.movie.id;
    if (!movie) return Promise.resolve();
    return this.mutation(async (generation) => {
      await this.api.request(
        `/api/v1/movies/${encodeURIComponent(movie)}/files/${encodeURIComponent(file)}`,
        "DELETE",
      );
      if (generation === this.generation) await this.select(movie);
    });
  }
  deleteFiles(id: string) {
    return this.mutation(async () => {
      await this.api.request(`/api/v1/movies/${encodeURIComponent(id)}/files`, "DELETE");
      this.patchMovie(id, { available_count: 0, version_count: 0 });
    });
  }
  async playback(input: () => Promise<MoviePlaybackInput>): Promise<MoviePlayback | null> {
    const movie = this.state.selected?.movie.id;
    if (!movie || this.state.loading || this.state.busy) return null;
    const generation = this.generation;
    try {
      const request = await input();
      if (generation !== this.generation) return null;
      const result = await this.api.request<MoviePlayback>(
        `/api/v1/movies/${movie}/playback`,
        "POST",
        request,
      );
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
        if (page.next_cursor === cursor)
          throw new Error("The movie list did not advance. Reload it and try again.");
        this.publish({
          movies: [...this.state.movies, ...page.items],
          movieCursor: page.next_cursor ?? null,
        });
      } else if (type === "reviews") {
        const page = await this.api.request<MovieReviewPage>(
          `/api/v1/movies/reviews?cursor=${encodeURIComponent(cursor)}`,
        );
        if (generation !== this.generation) return;
        if (page.next_cursor === cursor)
          throw new Error("The review list did not advance. Reload it and try again.");
        this.publish({
          reviews: [...this.state.reviews, ...page.items],
          reviewCursor: page.next_cursor ?? null,
        });
      } else {
        const page = await this.api.request<MovieVersionPage>(
          `/api/v1/movies/${this.state.selected!.movie.id}/versions?${type === "extras" ? "extras=true" : `edition_id=${this.state.edition}`}&cursor=${encodeURIComponent(cursor)}`,
        );
        if (generation !== this.generation) return;
        if (page.next_cursor === cursor)
          throw new Error("The version list did not advance. Reload it and try again.");
        if (type === "versions")
          this.publish({
            versions: [...this.state.versions, ...page.items],
            versionCursor: page.next_cursor ?? null,
          });
        else
          this.publish({
            extras: [...this.state.extras, ...page.items],
            extraCursor: page.next_cursor ?? null,
          });
      }
    });
  }
  reviews() {
    return this.read(async (generation) => {
      const page = await this.api.request<MovieReviewPage>("/api/v1/movies/reviews");
      if (generation === this.generation)
        this.publish({ reviews: page.items, reviewCursor: page.next_cursor ?? null });
    });
  }
  match(item: string, input: MovieMatch) {
    return this.mutation(async (generation) => {
      await this.api.request(
        `/api/v1/movies/items/${encodeURIComponent(item)}/match`,
        "PUT",
        input,
      );
      if (generation !== this.generation) return;
      const refreshGeneration = this.generation + 1;
      await this.refresh();
      if (this.generation === refreshGeneration) await this.reviews();
    });
  }
}
