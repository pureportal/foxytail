import type { CatalogPage, Item, ArtworkRef } from "@foxytail/contracts";
import { withArtwork } from "./artwork.ts";
import { catalog_items, type Api } from "@foxytail/sdk";

export type CatalogFilter = {
  query?: string;
  library_id?: string;
  kind?: string;
  favorites?: boolean;
  continue_watching?: boolean;
  group_series?: boolean;
};

type State = {
  items: Item[];
  nextCursor: string | null;
  loading: boolean;
};
const pageSize = 50;
const empty = (): State => ({ items: [], nextCursor: null, loading: false });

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
    const cursor = result.next_cursor;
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
      ["query", "library_id", "kind", "favorites", "continue_watching", "group_series"] as const
    ).every((key) => this.filter[key] === filter[key]);
    this.filter = { ...filter };
    this.cursors.clear();
    this.publish({ ...(unchanged ? this.state : empty()), nextCursor: null, loading: true });
    try {
      const result = await catalog_items(this.api, { ...this.filter, limit: pageSize });
      if (generation !== this.generation) return;
      this.publish({ items: result.items, nextCursor: this.page(result) });
    } catch (error) {
      if (generation === this.generation) throw error;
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
      const result = await catalog_items(this.api, {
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
