import type { Api } from "@foxytail/sdk";
import type {
  Library,
  Collection,
  CollectionChoice,
  CollectionTarget,
  CollectionEntry,
  CollectionPage,
  CollectionChoicePage,
  CollectionEntryPage,
  CollectionAction,
  WatchlistPage,
} from "@foxytail/contracts";

type State = {
  libraries: Library[];
  library: string;
  collections: Collection[];
  selected: Collection | null;
  entries: CollectionEntry[];
  choices: CollectionChoice[];
  watchlist: WatchlistPage["items"];
  collectionCursor: string | null;
  entryCursor: string | null;
  choiceCursor: string | null;
  watchlistCursor: string | null;
  query: string;
  busy: boolean;
  loading: boolean;
};
const empty = (): State => ({
  libraries: [],
  library: "",
  collections: [],
  selected: null,
  entries: [],
  choices: [],
  watchlist: [],
  collectionCursor: null,
  entryCursor: null,
  choiceCursor: null,
  watchlistCursor: null,
  query: "",
  busy: false,
  loading: false,
});
export function collectionTargetKey(target: CollectionTarget) {
  return `${target.type}:${target.id}`;
}
export function collectionChoiceLabel(choice: CollectionChoice) {
  return `${choice.title} (${choice.target.type === "series" ? "Series" : choice.target.type === "release" ? "Album" : choice.target.type === "movie" ? "Movie" : choice.kind === "music" ? "Track" : "Video"})`;
}
export class Collections {
  private state = empty();
  private generation = 0;
  private operation = 0;
  private listeners = new Set<() => void>();
  private api: Api;
  constructor(api: Api) {
    this.api = api.sessionClient();
  }
  getSnapshot = () => this.state;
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
    this.operation++;
    this.state = empty();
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
  private scopeQuery() {
    return this.state.library ? `library_id=${encodeURIComponent(this.state.library)}` : "";
  }
  private async lists(generation: number) {
    const [collections, watchlist] = await Promise.all([
      this.api.request<CollectionPage>(`/api/v1/collections?${this.scopeQuery()}`),
      this.api.request<WatchlistPage>(`/api/v1/watchlist?${this.scopeQuery()}`),
    ]);
    if (generation === this.generation)
      this.publish({
        collections: collections.items,
        collectionCursor: collections.next_cursor ?? null,
        watchlist: watchlist.items,
        watchlistCursor: watchlist.next_cursor ?? null,
      });
  }
  refresh() {
    this.generation++;
    this.publish({
      selected: null,
      entries: [],
      choices: [],
      entryCursor: null,
      choiceCursor: null,
    });
    return this.load(async (generation) => {
      const libraries = await this.api.request<Library[]>("/api/v1/libraries");
      if (generation !== this.generation) return;
      this.publish({ libraries });
      await this.lists(generation);
      if (generation === this.generation) await this.search(this.state.query);
    });
  }
  filter(library: string) {
    this.state = { ...empty(), libraries: this.state.libraries, library };
    return this.refresh();
  }
  async select(id: string) {
    this.generation++;
    if (id !== this.state.selected?.id)
      this.publish({ selected: null, entries: [], entryCursor: null });
    if (!id) return;
    await this.load(async (generation) => {
      const page = await this.api.request<CollectionEntryPage>(
        `/api/v1/collections/${encodeURIComponent(id)}/entries`,
      );
      if (generation !== this.generation) return;
      this.publish({
        selected: page.collection,
        library: page.collection.library_id,
        entries: page.items,
        entryCursor: page.next_cursor ?? null,
      });
      await this.lists(generation);
      if (generation === this.generation) await this.search(this.state.query);
    });
  }
  search(query: string) {
    this.generation++;
    this.publish({ query, choices: [], choiceCursor: null });
    return this.load(async (generation) => {
      const page = await this.api.request<CollectionChoicePage>(
        `/api/v1/collections/choices?${this.scopeQuery()}&query=${encodeURIComponent(query)}`,
      );
      if (generation === this.generation)
        this.publish({ choices: page.items, choiceCursor: page.next_cursor ?? null });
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
  create(name: string, library = this.state.library) {
    if (!library) return Promise.reject(new Error("Choose a library."));
    return this.mutation(async (generation) => {
      const collection = await this.api.request<Collection>("/api/v1/collections", "POST", {
        library_id: library,
        name: name.trim(),
      });
      if (generation === this.generation) await this.select(collection.id);
    });
  }
  rename(name: string) {
    const selected = this.state.selected;
    if (!selected) return Promise.resolve();
    return this.mutation(async (generation) => {
      const saved = await this.api.request<Collection>(
        `/api/v1/collections/${selected.id}`,
        "PUT",
        { revision: selected.revision, name: name.trim() },
      );
      if (generation === this.generation) {
        this.publish({ selected: saved });
        await this.lists(generation);
      }
    });
  }
  delete() {
    const selected = this.state.selected;
    if (!selected) return Promise.resolve();
    return this.mutation(async (generation) => {
      await this.api.request(`/api/v1/collections/${selected.id}`, "DELETE", {
        revision: selected.revision,
      });
      if (generation === this.generation) await this.refresh();
    });
  }
  edit(action: CollectionAction) {
    const selected = this.state.selected;
    if (!selected) return Promise.resolve();
    return this.mutation(async (generation) => {
      await this.api.request<Collection>(`/api/v1/collections/${selected.id}/entries`, "POST", {
        revision: selected.revision,
        action,
      });
      if (generation === this.generation) await this.select(selected.id);
    });
  }
  watch(choice: CollectionChoice, saved: boolean) {
    return this.mutation(async (generation) => {
      await this.api.request("/api/v1/watchlist", "PUT", { target: choice.target, saved });
      if (generation !== this.generation) return;
      const key = collectionTargetKey(choice.target);
      this.publish({
        choices: this.state.choices.map((value) =>
          collectionTargetKey(value.target) === key ? { ...value, watchlisted: saved } : value,
        ),
        entries: this.state.entries.map((entry) =>
          collectionTargetKey(entry.choice.target) === key
            ? { ...entry, choice: { ...entry.choice, watchlisted: saved } }
            : entry,
        ),
      });
      await this.lists(generation);
    });
  }
  more(kind: "collections" | "entries" | "choices" | "watchlist") {
    if (this.state.loading || this.state.busy) return Promise.resolve();
    return this.load(async (generation) => {
      if (kind === "entries") {
        const { selected, entryCursor } = this.state;
        if (!selected || !entryCursor) return;
        const page = await this.api.request<CollectionEntryPage>(
          `/api/v1/collections/${selected.id}/entries?revision=${selected.revision}&cursor=${entryCursor}`,
        );
        if (generation === this.generation) {
          if (page.next_cursor === entryCursor) throw new Error("Refresh the collection.");
          this.publish({
            entries: [...this.state.entries, ...page.items],
            entryCursor: page.next_cursor ?? null,
          });
        }
      } else if (kind === "choices") {
        const cursor = this.state.choiceCursor;
        if (!cursor) return;
        const page = await this.api.request<CollectionChoicePage>(
          `/api/v1/collections/choices?${this.scopeQuery()}&query=${encodeURIComponent(this.state.query)}&cursor=${encodeURIComponent(cursor)}`,
        );
        if (generation === this.generation) {
          if (page.next_cursor === cursor) throw new Error("Refresh the search.");
          this.publish({
            choices: [...this.state.choices, ...page.items],
            choiceCursor: page.next_cursor ?? null,
          });
        }
      } else if (kind === "collections") {
        const cursor = this.state.collectionCursor;
        if (!cursor) return;
        const page = await this.api.request<CollectionPage>(
          `/api/v1/collections?${this.scopeQuery()}&cursor=${cursor}`,
        );
        if (generation === this.generation) {
          if (page.next_cursor === cursor) throw new Error("Refresh collections.");
          this.publish({
            collections: [...this.state.collections, ...page.items],
            collectionCursor: page.next_cursor ?? null,
          });
        }
      } else {
        const cursor = this.state.watchlistCursor;
        if (!cursor) return;
        const page = await this.api.request<WatchlistPage>(
          `/api/v1/watchlist?${this.scopeQuery()}&cursor=${cursor}`,
        );
        if (generation === this.generation) {
          if (page.next_cursor === cursor) throw new Error("Refresh the watchlist.");
          this.publish({
            watchlist: [...this.state.watchlist, ...page.items],
            watchlistCursor: page.next_cursor ?? null,
          });
        }
      }
    });
  }
}
