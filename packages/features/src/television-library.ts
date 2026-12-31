import {
  allPages,
  create_episode_order,
  delete_episode_order,
  get_episode_order,
  get_expected_episodes,
  get_series,
  get_series_facets,
  list_episode_order_history,
  list_episode_orders,
  list_episodes,
  list_expected_episode_history,
  list_series_reviews,
  mark_episode_watched,
  mark_season_watched,
  match_series,
  restore_episode_order,
  restore_expected_episodes,
  save_watchlist_entry,
  search_order_members,
  select_episode_order,
  update_episode_order,
  update_expected_episodes,
  type Api,
} from "@foxytail/sdk";
import { withArtwork } from "./artwork.ts";
import { seriesTmdbId, setSeriesFollowed } from "./following.ts";
import { setTitleFavorite, setTitleWatched } from "./title-state.ts";
import type {
  TelevisionSeries,
  TelevisionSeriesPage,
  TelevisionSeriesDetail,
  TelevisionEpisodePage,
  TelevisionReviewPage,
  TelevisionMatch,
  TelevisionOrder,
  TelevisionOrderDefinition,
  TelevisionExpectedCatalog,
  TelevisionEpisodeChoice,
  TelevisionHistoryPage,
  TelevisionFacets,
  ArtworkRef,
} from "@foxytail/contracts";
import { defaultSeriesFilters, seriesFilterQuery, type SeriesFilters } from "./title-filters.ts";

interface TelevisionState {
  series: TelevisionSeriesPage["items"];
  selected: TelevisionSeriesDetail | null;
  episodes: TelevisionEpisodePage["items"];
  reviews: TelevisionReviewPage["items"];
  seriesCursor: string | null;
  episodeCursor: string | null;
  reviewCursor: string | null;
  order: string;
  orders: TelevisionOrder[];
  choices: TelevisionEpisodeChoice[];
  choiceCursor: string | null;
  season: number | null;
  query: string;
  filters: SeriesFilters;
  facets: TelevisionFacets;
  loading: boolean;
  failed: boolean;
}
type EpisodeView = Pick<TelevisionState, "selected" | "order" | "orders" | "season">;

const initial = (): TelevisionState => ({
  series: [],
  selected: null,
  episodes: [],
  reviews: [],
  seriesCursor: null,
  episodeCursor: null,
  reviewCursor: null,
  order: "aired",
  orders: [],
  choices: [],
  choiceCursor: null,
  season: null,
  query: "",
  filters: defaultSeriesFilters,
  facets: { tags: [], genres: [], categories: [], unavailable: false, resolutions: [] },
  loading: false,
  failed: false,
});

export class TelevisionLibrary {
  private state = initial();
  private generation = 0;
  private listGeneration = 0;
  private listeners = new Set<() => void>();
  private api: Api;
  private admin: boolean;
  private preferenceWrites: Promise<void> = Promise.resolve();
  constructor(api: Api, admin: boolean) {
    this.api = api;
    this.admin = admin;
  }
  getSnapshot = () => this.state;
  updateArtwork(id: string, artwork: ArtworkRef | null) {
    this.publish({
      series: this.state.series.map((series) => withArtwork(series, id, artwork)),
      selected: this.state.selected
        ? { ...this.state.selected, series: withArtwork(this.state.selected.series, id, artwork) }
        : null,
    });
  }
  private patchSeries(id: string, patch: Partial<TelevisionSeries>) {
    const selected = this.state.selected;
    this.publish({
      series: this.state.series.map((series) =>
        series.id === id ? { ...series, ...patch } : series,
      ),
      selected:
        selected?.series.id === id
          ? { ...selected, series: { ...selected.series, ...patch } }
          : selected,
    });
  }
  async setFavorite(id: string, favorite: boolean) {
    await setTitleFavorite(this.api, { type: "series", id }, favorite);
    this.patchSeries(id, { favorite });
  }
  async setWatchlisted(id: string, watchlisted: boolean) {
    await save_watchlist_entry(this.api, { target: { type: "series", id }, saved: watchlisted });
    this.patchSeries(id, { watchlisted });
  }
  async setFollowed({ id, externalIds }: TelevisionSeries, followed: boolean) {
    const tmdbId = seriesTmdbId({ externalIds });
    if (!tmdbId) return;
    await setSeriesFollowed(this.api, tmdbId, followed);
    this.patchSeries(id, { followed });
  }
  async setWatched(id: string, watched: boolean) {
    await setTitleWatched(this.api, { type: "series", id }, watched);
    const series =
      this.state.selected?.series.id === id
        ? this.state.selected.series
        : this.state.series.find((entry) => entry.id === id);
    this.patchSeries(id, { watchedCount: watched ? (series?.episodeCount ?? 0) : 0 });
    if (this.state.selected?.series.id === id)
      await this.load((generation) => this.reloadSelected(generation));
  }
  private async reloadSelected(generation: number) {
    const id = this.state.selected!.series.id;
    const [detail, page] = await Promise.all([
      get_series(this.api, { id }),
      this.episodePage(
        this.state,
        undefined,
        Math.min(Math.max(this.state.episodes.length, 50), 200),
      ),
    ]);
    if (generation !== this.generation) return;
    this.patchSeries(id, { watchedCount: detail.series.watchedCount });
    this.publish({
      selected: detail,
      episodes: page.items,
      episodeCursor: page.nextCursor ?? null,
    });
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  private publish(change: Partial<TelevisionState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }
  private async load(work: (generation: number) => Promise<void>) {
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
  clear() {
    this.generation++;
    this.listGeneration++;
    this.state = initial();
    this.listeners.forEach((listener) => listener());
  }
  private seriesPath(cursor?: string) {
    const { query, filters } = this.state;
    return `/api/v1/series?query=${encodeURIComponent(query)}${seriesFilterQuery(filters, query)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  }
  async loadFacets() {
    const facets = await get_series_facets(this.api);
    this.publish({ facets });
  }
  refresh(query = this.state.query, filters = this.state.filters) {
    const { facets, series, seriesCursor } = this.state;
    const unchanged =
      query === this.state.query &&
      seriesFilterQuery(filters) === seriesFilterQuery(this.state.filters);
    this.clear();
    this.publish({ query, filters, facets, ...(unchanged ? { series, seriesCursor } : {}) });
    const list = this.listGeneration;
    return this.load(async () => {
      const series = await this.api.request<TelevisionSeriesPage>(this.seriesPath());
      if (list === this.listGeneration)
        this.publish({
          series: series.items,
          seriesCursor: series.nextCursor ?? null,
        });
    });
  }
  reviews() {
    if (!this.admin) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await list_series_reviews(this.api);
      if (generation === this.generation)
        this.publish({ reviews: page.items, reviewCursor: page.nextCursor ?? null });
    });
  }
  moreSeries() {
    const cursor = this.state.seriesCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await this.api.request<TelevisionSeriesPage>(this.seriesPath(cursor));
      if (generation !== this.generation) return;
      if (page.nextCursor === cursor) throw new Error("Refresh series and try again.");
      this.publish({
        series: [
          ...this.state.series,
          ...page.items.filter(
            (item) => !this.state.series.some((existing) => existing.id === item.id),
          ),
        ],
        seriesCursor: page.nextCursor ?? null,
      });
    });
  }
  moreReviews() {
    const cursor = this.state.reviewCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await list_series_reviews(this.api, { cursor });
      if (generation !== this.generation) return;
      if (page.nextCursor === cursor) throw new Error("Refresh matches and try again.");
      this.publish({
        reviews: [
          ...this.state.reviews,
          ...page.items.filter(
            (item) => !this.state.reviews.some((existing) => existing.item.id === item.item.id),
          ),
        ],
        reviewCursor: page.nextCursor ?? null,
      });
    });
  }
  select(id: string) {
    this.generation++;
    this.publish({
      ...(this.state.selected?.series.id === id
        ? {}
        : { selected: null, episodes: [], episodeCursor: null, season: null }),
      choices: [],
      choiceCursor: null,
    });
    return this.load(async (generation) => {
      const [detail, orders] = await Promise.all([
        get_series(this.api, { id }),
        allPages((query) => list_episode_orders(this.api, { id }, query)),
      ]);
      if (generation !== this.generation) return;
      const view: EpisodeView = {
        selected: detail,
        orders,
        order: detail.selectedOrder.orderId ?? detail.selectedOrder.basis!,
        season:
          detail.selectedOrder.basis === "aired"
            ? ([...detail.seasons]
                .filter((season) => season.number > 0)
                .sort((a, b) => a.number - b.number)[0]?.number ??
              detail.seasons[0]?.number ??
              null)
            : null,
      };
      const page = await this.episodePage(view);
      if (generation === this.generation)
        this.publish({ ...view, episodes: page.items, episodeCursor: page.nextCursor ?? null });
    });
  }
  close() {
    this.generation++;
    this.publish({ selected: null, episodes: [], episodeCursor: null, loading: false });
  }
  private episodePage(view: EpisodeView, cursor?: string, limit?: number) {
    return list_episodes(
      this.api,
      { id: view.selected!.series.id },
      { ...this.orderQuery(view), season: view.season ?? undefined, cursor, limit },
    );
  }
  private orderQuery({ order: basis, orders }: EpisodeView) {
    if (basis === "aired" || basis === "absolute") return { order: basis } as const;
    const order = orders.find((order) => order.id === basis);
    if (!order) throw new Error("Refresh series and choose an episode order.");
    return { orderId: order.id, orderRevision: order.revision };
  }
  filter(order: string, season: number | null) {
    if (!this.state.selected) return Promise.resolve();
    const changed = order !== this.state.order;
    const series = this.state.selected.series.id;
    this.generation++;
    this.publish({ order, season, episodeCursor: null });
    return this.load(async (generation) => {
      try {
        if (changed) await this.saveOrderChoice(series, order, generation);
        if (generation !== this.generation) return;
        const [detail, page] = await Promise.all([
          changed ? get_series(this.api, { id: series }) : null,
          this.episodePage(this.state),
        ]);
        if (generation === this.generation)
          this.publish({
            ...(detail && { selected: detail }),
            episodes: page.items,
            episodeCursor: page.nextCursor ?? null,
          });
      } catch (error) {
        if (generation === this.generation) this.publish({ episodes: [] });
        throw error;
      }
    });
  }
  private saveOrderChoice(series: string, order: string, generation: number) {
    this.preferenceWrites = this.preferenceWrites
      .catch(() => {})
      .then(async () => {
        if (generation !== this.generation) return;
        await select_episode_order(
          this.api,
          { id: series },
          order === "aired" || order === "absolute"
            ? { basis: order, orderId: null }
            : { basis: null, orderId: order },
        );
      });
    return this.preferenceWrites;
  }
  moreEpisodes() {
    const cursor = this.state.episodeCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await this.episodePage(this.state, cursor);
      if (generation !== this.generation) return;
      if (page.nextCursor === cursor) throw new Error("Refresh episodes and try again.");
      this.publish({
        episodes: [
          ...this.state.episodes,
          ...page.items.filter(
            (item) =>
              !this.state.episodes.some((existing) => existing.occurrenceId === item.occurrenceId),
          ),
        ],
        episodeCursor: page.nextCursor ?? null,
      });
    });
  }
  async assign(item: string, match: TelevisionMatch) {
    return this.load(async (generation) => {
      await match_series(this.api, { id: item }, match);
      if (generation !== this.generation) return;
      const refreshGeneration = this.generation + 1;
      await this.refresh();
      if (this.generation === refreshGeneration) await this.reviews();
    });
  }
  async watched(id: string, watched: boolean) {
    return this.load(async (generation) => {
      await mark_episode_watched(this.api, { id }, { watched });
      if (generation === this.generation) await this.reloadSelected(generation);
    });
  }
  seasonWatched(season: number, watched: boolean) {
    const id = this.state.selected!.series.id;
    return this.load(async (generation) => {
      await mark_season_watched(this.api, { id }, { season, watched }, this.orderQuery(this.state));
      if (generation === this.generation) await this.reloadSelected(generation);
    });
  }
  async definition(id: string) {
    const generation = this.generation;
    try {
      const definition = await get_episode_order(this.api, { id });
      return generation === this.generation ? definition : null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    }
  }
  async saveOrder(id: string | null, definition: TelevisionOrderDefinition) {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      if (id) await update_episode_order(this.api, { id }, definition);
      else await create_episode_order(this.api, { id: series }, definition);
      if (generation === this.generation) await this.select(series);
    });
  }
  async deleteOrder(id: string) {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      await delete_episode_order(this.api, { id });
      if (generation === this.generation) await this.select(series);
    });
  }
  async expected() {
    const generation = this.generation;
    const series = this.state.selected!.series.id;
    try {
      const catalog = await get_expected_episodes(this.api, { id: series });
      return generation === this.generation ? catalog : null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    }
  }
  async saveExpected(catalog: TelevisionExpectedCatalog) {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      await update_expected_episodes(this.api, { id: series }, catalog);
      if (generation === this.generation) await this.select(series);
    });
  }
  choices() {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      const page = await search_order_members(this.api, { id: series });
      if (generation === this.generation)
        this.publish({ choices: page.items, choiceCursor: page.nextCursor ?? null });
    });
  }
  moreChoices() {
    const cursor = this.state.choiceCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      const page = await search_order_members(this.api, { id: series }, { cursor });
      if (generation !== this.generation) return;
      if (page.nextCursor === cursor) throw new Error("Refresh episode choices and try again.");
      this.publish({
        choices: [
          ...this.state.choices,
          ...page.items.filter((choice) => !this.state.choices.some((old) => old.id === choice.id)),
        ],
        choiceCursor: page.nextCursor ?? null,
      });
    });
  }
  history(orderId: string | null, cursor?: number): Promise<TelevisionHistoryPage> {
    const series = this.state.selected!.series.id;
    return orderId
      ? list_episode_order_history(this.api, { id: orderId }, { cursor })
      : list_expected_episode_history(this.api, { id: series }, { cursor });
  }
  restore(orderId: string | null, historyId: number, revision: number) {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      if (orderId) await restore_episode_order(this.api, { id: orderId }, { historyId, revision });
      else await restore_expected_episodes(this.api, { id: series }, { historyId, revision });
      if (generation === this.generation) await this.select(series);
    });
  }
}

export function seriesOverview(metadata: Record<string, unknown> | null | undefined) {
  if (typeof metadata?.series_overview === "string") return metadata.series_overview;
  return typeof metadata?.overview === "string" && !metadata.episode_details
    ? metadata.overview
    : "";
}

export function seasonLabels({
  number,
  watched,
}: Pick<TelevisionSeriesDetail["seasons"][number], "number" | "watched">) {
  const name = number === 0 ? "Specials" : `Season ${number}`;
  return {
    name,
    download: `Download ${name.toLowerCase()}`,
    watched: `Mark ${name.toLowerCase()} ${watched ? "unwatched" : "watched"}`,
  };
}

export function seriesCardMeta(series: {
  availableCount: number;
  episodeCount: number;
  genres: string[];
}) {
  const episodes =
    series.availableCount === series.episodeCount
      ? `${series.episodeCount} episodes`
      : `${series.availableCount}/${series.episodeCount} episodes`;
  return [episodes, series.genres[0]].filter(Boolean).join(" · ");
}
