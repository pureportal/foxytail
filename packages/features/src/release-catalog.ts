import type { ReleasePage } from "@foxytail/contracts";
import { request_releases, type Api } from "@foxytail/sdk";

type State = {
  items: ReleasePage["items"];
  search: ReleasePage["search"];
  nextCursor: string | null;
  canPrevious: boolean;
  loading: boolean;
  loaded: boolean;
};
const empty = (): State => ({
  items: [],
  search: null,
  nextCursor: null,
  canPrevious: false,
  loading: false,
  loaded: false,
});

export class ReleaseCatalog {
  private api: Api;
  private request: string;
  private searchId: string | undefined;
  private generation = 0;
  private history: (string | undefined)[] = [undefined];
  private state = empty();
  private listeners = new Set<() => void>();

  constructor(api: Api, request: string) {
    this.api = api.sessionClient();
    this.request = request;
  }

  getSnapshot = () => this.state;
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
    this.history = [undefined];
    this.searchId = undefined;
    this.publish(empty());
  }
  refresh(searchId?: string) {
    return this.load([undefined], searchId);
  }
  next() {
    if (this.state.loading || !this.state.nextCursor) return Promise.resolve();
    return this.load([...this.history, this.state.nextCursor], this.searchId);
  }
  previous() {
    if (this.state.loading || this.history.length < 2) return Promise.resolve();
    return this.load(this.history.slice(0, -1), this.searchId);
  }
  private async load(history: (string | undefined)[], searchId?: string) {
    const generation = ++this.generation;
    this.publish({ loading: true });
    try {
      const result = await request_releases(
        this.api,
        { id: this.request },
        {
          search_id: searchId,
          cursor: history.at(-1),
          limit: 50,
        },
      );
      if (generation !== this.generation) return;
      const cursor = result.next_cursor;
      if (
        typeof result.cursor !== "string" ||
        !result.cursor ||
        result.cursor.length > 2048 ||
        result.items.length > 50 ||
        new Set(result.items.map((item) => item.id)).size !== result.items.length ||
        (cursor !== null &&
          (typeof cursor !== "string" ||
            !cursor ||
            cursor.length > 2048 ||
            result.items.length !== 50 ||
            cursor === result.cursor ||
            history.includes(cursor))) ||
        (searchId &&
          (result.items.some((item) => item.search_id !== searchId) ||
            (result.search && result.search.id !== searchId)))
      )
        throw new Error("Invalid release page. Reload releases.");
      this.history = [...history.slice(0, -1), result.cursor];
      this.searchId = searchId;
      this.publish({
        items: result.items,
        search: result.search,
        nextCursor: cursor,
        canPrevious: history.length > 1,
        loaded: true,
      });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
}
