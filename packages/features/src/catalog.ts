import type {
  CatalogPage,
  Item,
  ArtworkRef,
  CatalogSection,
  CatalogSort,
} from "@foxytail/contracts";
import { withArtwork } from "./artwork.ts";
import { isBookKind } from "./books.ts";
import { search_library, type Api } from "@foxytail/sdk";

export type TitleTarget = { type: "series" | "movie" | "release" | "book"; id: string };

export const titleTargetLabels: Record<TitleTarget["type"], string> = {
  series: "Episodes",
  movie: "Details",
  release: "Album",
  book: "Details",
};

export function itemTitle(item: Item): TitleTarget | null {
  if (item.seriesId) return { type: "series", id: item.seriesId };
  if (item.movieId) return { type: "movie", id: item.movieId };
  if (item.releaseId) return { type: "release", id: item.releaseId };
  if (isBookKind(item.kind)) return { type: "book", id: item.id };
  return null;
}

export type PosterIcon = "movies" | "series" | "music" | "book";

export const titlePosterIcons: Record<TitleTarget["type"], PosterIcon> = {
  movie: "movies",
  series: "series",
  release: "music",
  book: "book",
};

export function itemPosterIcon(item: Item): PosterIcon {
  const target = itemTitle(item);
  if (target) return titlePosterIcons[target.type];
  return item.kind === "series" || item.kind === "music" ? item.kind : "movies";
}

export function itemTitles(items: Item[]) {
  const titles = new Map<string, { target: TitleTarget; title: string }>();
  for (const item of items) {
    const target = itemTitle(item);
    if (!target) continue;
    const key = `${target.type}:${target.id}`;
    if (!titles.has(key)) titles.set(key, { target, title: item.parentTitle ?? item.title });
  }
  return [...titles.values()];
}

export const catalogSectionLabels: Record<CatalogSection, string> = {
  movies: "Movies",
  "movies/tv": "Movies · TV",
  "movies/anime": "Movies · Anime",
  series: "Series",
  "series/tv": "Series · TV",
  "series/anime": "Series · Anime",
  books: "Books",
  music: "Music",
  adult: "Adult",
};

export const catalogSortLabels: Record<Exclude<CatalogSort, "listed">, string> = {
  added: "Recently added",
  title: "A–Z",
  year: "Year: newest",
};

export type CatalogFilter = {
  query?: string;
  libraryId?: string;
  section?: CatalogSection;
  sort?: CatalogSort;
  favorites?: boolean;
  continueWatching?: boolean;
  unwatched?: boolean;
  groupTitles?: boolean;
};

type State = {
  items: Item[];
  nextCursor: string | null;
  loading: boolean;
  failed: boolean;
};
const pageSize = 50;
const empty = (): State => ({ items: [], nextCursor: null, loading: false, failed: false });

export class Catalog {
  private api: Api;
  private state = empty();
  private filter: CatalogFilter = {};
  private generation = 0;
  private cursors = new Set<string>();
  private listeners = new Set<() => void>();

  constructor(api: Api) {
    this.api = api.sessionClient();
  }

  getSnapshot = () => this.state;
  updateArtwork(id: string, artwork: ArtworkRef | null) {
    this.publish({ items: this.state.items.map((item) => withArtwork(item, id, artwork)) });
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(change: Partial<State>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  clear() {
    this.generation++;
    this.filter = {};
    this.cursors.clear();
    this.publish(empty());
  }

  private page(result: CatalogPage) {
    const cursor = result.nextCursor;
    if (
      result.items.length > pageSize ||
      (cursor !== null &&
        (typeof cursor !== "string" ||
          !cursor ||
          cursor.length > 1024 ||
          result.items.length !== pageSize ||
          this.cursors.has(cursor)))
    )
      throw new Error("Invalid catalog page. Refresh the library.");
    if (cursor) this.cursors.add(cursor);
    return cursor;
  }

  async refresh(filter: CatalogFilter = {}) {
    const generation = ++this.generation;
    const unchanged = (
      [
        "query",
        "libraryId",
        "section",
        "sort",
        "favorites",
        "continueWatching",
        "unwatched",
        "groupTitles",
      ] as const
    ).every((key) => this.filter[key] === filter[key]);
    this.filter = { ...filter };
    this.cursors.clear();
    this.publish({
      ...(unchanged ? this.state : empty()),
      nextCursor: null,
      loading: true,
      failed: false,
    });
    try {
      const result = await search_library(this.api, { ...this.filter, limit: pageSize });
      if (generation !== this.generation) return;
      this.publish({ items: result.items, nextCursor: this.page(result) });
    } catch (error) {
      if (generation !== this.generation) return;
      this.publish({ failed: true });
      throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }

  async more() {
    const { nextCursor: cursor, loading } = this.state;
    if (cursor === null || loading) return;
    const generation = this.generation;
    this.publish({ loading: true });
    try {
      const result = await search_library(this.api, {
        ...this.filter,
        limit: pageSize,
        cursor,
      });
      if (generation !== this.generation) return;
      const nextCursor = this.page(result);
      const existing = new Set(this.state.items.map((item) => item.id));
      const additions = result.items.filter((item) => !existing.has(item.id));
      this.publish({ items: [...this.state.items, ...additions], nextCursor });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
}
