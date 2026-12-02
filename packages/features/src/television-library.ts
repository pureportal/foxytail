import { watchlist_save, type Api } from "@foxytail/sdk";
import { withArtwork } from "./artwork.ts";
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
  TelevisionEpisodeChoicePage,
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
}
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
    await watchlist_save(this.api, { target: { type: "series", id }, saved: watchlisted });
    this.patchSeries(id, { watchlisted });
  }
  async setWatched(id: string, watched: boolean) {
    await setTitleWatched(this.api, { type: "series", id }, watched);
    const series =
      this.state.selected?.series.id === id
        ? this.state.selected.series
        : this.state.series.find((entry) => entry.id === id);
    this.patchSeries(id, { watched_count: watched ? (series?.episode_count ?? 0) : 0 });
    if (this.state.selected?.series.id === id)
      await this.filter(this.state.order, this.state.season);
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
    this.publish({ loading: true });
    try {
      await work(generation);
    } catch (error) {
      if (generation === this.generation) throw error;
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
    return `/api/v1/television/series?query=${encodeURIComponent(this.state.query)}${seriesFilterQuery(this.state.filters)}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  }
  async loadFacets() {
    const facets = await this.api.request<TelevisionFacets>("/api/v1/television/series/facets");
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
          seriesCursor: series.next_cursor ?? null,
        });
    });
  }
  reviews() {
    if (!this.admin) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await this.api.request<TelevisionReviewPage>("/api/v1/television/reviews");
      if (generation === this.generation)
        this.publish({ reviews: page.items, reviewCursor: page.next_cursor ?? null });
    });
  }
  moreSeries() {
    const cursor = this.state.seriesCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await this.api.request<TelevisionSeriesPage>(this.seriesPath(cursor));
      if (generation !== this.generation) return;
      if (page.next_cursor === cursor) throw new Error("Refresh series and try again.");
      this.publish({
        series: [
          ...this.state.series,
          ...page.items.filter(
            (item) => !this.state.series.some((existing) => existing.id === item.id),
          ),
        ],
        seriesCursor: page.next_cursor ?? null,
      });
    });
  }
  moreReviews() {
    const cursor = this.state.reviewCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await this.api.request<TelevisionReviewPage>(
        `/api/v1/television/reviews?cursor=${encodeURIComponent(cursor)}`,
      );
      if (generation !== this.generation) return;
      if (page.next_cursor === cursor) throw new Error("Refresh matches and try again.");
      this.publish({
        reviews: [
          ...this.state.reviews,
          ...page.items.filter(
            (item) => !this.state.reviews.some((existing) => existing.item.id === item.item.id),
          ),
        ],
        reviewCursor: page.next_cursor ?? null,
      });
    });
  }
  select(id: string) {
    this.generation++;
    this.publish({
      selected: null,
      episodes: [],
      episodeCursor: null,
      season: null,
      choices: [],
      choiceCursor: null,
    });
    return this.load(async (generation) => {
      const [detail, orders] = await Promise.all([
        this.api.request<TelevisionSeriesDetail>(
          `/api/v1/television/series/${encodeURIComponent(id)}`,
        ),
        this.api.request<TelevisionOrder[]>(
          `/api/v1/television/series/${encodeURIComponent(id)}/orders`,
        ),
      ]);
      if (generation !== this.generation) return;
      this.publish({
        selected: detail,
        orders,
        order: detail.selected_order.order_id ?? detail.selected_order.basis!,
        season:
          detail.selected_order.basis === "aired"
            ? ([...detail.seasons]
                .filter((season) => season.number > 0)
                .sort((a, b) => a.number - b.number)[0]?.number ??
              detail.seasons[0]?.number ??
              null)
            : null,
      });
      const page = await this.api.request<TelevisionEpisodePage>(this.episodePath());
      if (generation === this.generation)
        this.publish({ episodes: page.items, episodeCursor: page.next_cursor ?? null });
    });
  }
  close() {
    this.generation++;
    this.publish({ selected: null, episodes: [], episodeCursor: null, loading: false });
  }
  private episodePath(cursor?: string) {
    const id = this.state.selected!.series.id;
    return `/api/v1/television/series/${encodeURIComponent(id)}/episodes?${this.orderQuery()}${this.state.season == null ? "" : `&season=${this.state.season}`}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
  }
  private orderQuery() {
    if (this.state.order === "aired" || this.state.order === "absolute")
      return `order=${this.state.order}`;
    const order = this.state.orders.find((order) => order.id === this.state.order);
    if (!order) throw new Error("Refresh series and choose an episode order.");
    return `order_id=${encodeURIComponent(order.id)}&order_revision=${order.revision}`;
  }
  filter(order: string, season: number | null) {
    if (!this.state.selected) return Promise.resolve();
    const changed = order !== this.state.order;
    const series = this.state.selected.series.id;
    this.generation++;
    this.publish({ order, season, episodes: [], episodeCursor: null });
    return this.load(async (generation) => {
      if (changed) {
        const write = this.preferenceWrites
          .catch(() => {})
          .then(async () => {
            if (generation !== this.generation) return;
            await this.api.request(
              `/api/v1/television/series/${encodeURIComponent(series)}/order`,
              "PUT",
              {
                basis: order === "aired" || order === "absolute" ? order : null,
                order_id: order === "aired" || order === "absolute" ? null : order,
              },
            );
          });
        this.preferenceWrites = write;
        await write;
        if (generation !== this.generation) return;
        const detail = await this.api.request<TelevisionSeriesDetail>(
          `/api/v1/television/series/${encodeURIComponent(series)}`,
        );
        if (generation !== this.generation) return;
        this.publish({ selected: detail });
      }
      const page = await this.api.request<TelevisionEpisodePage>(this.episodePath());
      if (generation === this.generation)
        this.publish({ episodes: page.items, episodeCursor: page.next_cursor ?? null });
    });
  }
  moreEpisodes() {
    const cursor = this.state.episodeCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    return this.load(async (generation) => {
      const page = await this.api.request<TelevisionEpisodePage>(this.episodePath(cursor));
      if (generation !== this.generation) return;
      if (page.next_cursor === cursor) throw new Error("Refresh episodes and try again.");
      this.publish({
        episodes: [
          ...this.state.episodes,
          ...page.items.filter(
            (item) =>
              !this.state.episodes.some(
                (existing) => existing.occurrence_id === item.occurrence_id,
              ),
          ),
        ],
        episodeCursor: page.next_cursor ?? null,
      });
    });
  }
  async assign(item: string, match: TelevisionMatch) {
    return this.load(async (generation) => {
      await this.api.request(
        `/api/v1/television/items/${encodeURIComponent(item)}/match`,
        "PUT",
        match,
      );
      if (generation !== this.generation) return;
      const refreshGeneration = this.generation + 1;
      await this.refresh();
      if (this.generation === refreshGeneration) await this.reviews();
    });
  }
  async watched(id: string, watched: boolean) {
    return this.load(async (generation) => {
      await this.api.request(
        `/api/v1/television/episodes/${encodeURIComponent(id)}/watched`,
        "PUT",
        {
          watched,
        },
      );
      if (generation === this.generation) await this.filter(this.state.order, this.state.season);
    });
  }
  async definition(id: string) {
    const generation = this.generation;
    try {
      const definition = await this.api.request<TelevisionOrderDefinition>(
        `/api/v1/television/orders/${encodeURIComponent(id)}`,
      );
      return generation === this.generation ? definition : null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    }
  }
  async saveOrder(id: string | null, definition: TelevisionOrderDefinition) {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      await this.api.request(
        id
          ? `/api/v1/television/orders/${encodeURIComponent(id)}`
          : `/api/v1/television/series/${encodeURIComponent(series)}/orders`,
        id ? "PUT" : "POST",
        definition,
      );
      if (generation === this.generation) await this.select(series);
    });
  }
  async deleteOrder(id: string) {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      await this.api.request(`/api/v1/television/orders/${encodeURIComponent(id)}`, "DELETE");
      if (generation === this.generation) await this.select(series);
    });
  }
  async expected() {
    const generation = this.generation;
    const series = this.state.selected!.series.id;
    try {
      const catalog = await this.api.request<TelevisionExpectedCatalog>(
        `/api/v1/television/series/${encodeURIComponent(series)}/expected`,
      );
      return generation === this.generation ? catalog : null;
    } catch (error) {
      if (generation === this.generation) throw error;
      return null;
    }
  }
  async saveExpected(catalog: TelevisionExpectedCatalog) {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      await this.api.request(
        `/api/v1/television/series/${encodeURIComponent(series)}/expected`,
        "PUT",
        catalog,
      );
      if (generation === this.generation) await this.select(series);
    });
  }
  choices() {
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      const page = await this.api.request<TelevisionEpisodeChoicePage>(
        `/api/v1/television/series/${encodeURIComponent(series)}/order-members`,
      );
      if (generation === this.generation)
        this.publish({ choices: page.items, choiceCursor: page.next_cursor ?? null });
    });
  }
  moreChoices() {
    const cursor = this.state.choiceCursor;
    if (!cursor || this.state.loading) return Promise.resolve();
    const series = this.state.selected!.series.id;
    return this.load(async (generation) => {
      const page = await this.api.request<TelevisionEpisodeChoicePage>(
        `/api/v1/television/series/${encodeURIComponent(series)}/order-members?cursor=${encodeURIComponent(cursor)}`,
      );
      if (generation !== this.generation) return;
      if (page.next_cursor === cursor) throw new Error("Refresh episode choices and try again.");
      this.publish({
        choices: [
          ...this.state.choices,
          ...page.items.filter((choice) => !this.state.choices.some((old) => old.id === choice.id)),
        ],
        choiceCursor: page.next_cursor ?? null,
      });
    });
  }
  history(orderId: string | null, cursor?: number) {
    const series = this.state.selected!.series.id;
    const path = orderId
      ? `/api/v1/television/orders/${encodeURIComponent(orderId)}/history`
      : `/api/v1/television/series/${encodeURIComponent(series)}/expected/history`;
    return this.api.request<TelevisionHistoryPage>(`${path}${cursor ? `?cursor=${cursor}` : ""}`);
  }
  restore(orderId: string | null, historyId: number, revision: number) {
    const series = this.state.selected!.series.id;
    const path = orderId
      ? `/api/v1/television/orders/${encodeURIComponent(orderId)}/history/${historyId}/restore`
      : `/api/v1/television/series/${encodeURIComponent(series)}/expected/history/${historyId}/restore`;
    return this.load(async (generation) => {
      await this.api.request(path, "POST", { revision });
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

export function seriesCardMeta(series: {
  available_count: number;
  episode_count: number;
  genres: string[];
}) {
  const episodes =
    series.available_count === series.episode_count
      ? `${series.episode_count} episodes`
      : `${series.available_count}/${series.episode_count} episodes`;
  return [episodes, series.genres[0]].filter(Boolean).join(" · ");
}
