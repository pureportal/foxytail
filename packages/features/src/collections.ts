import {
  allPages,
  change_collection_entries,
  create_collection,
  delete_collection,
  list_collection_entries,
  list_collections,
  list_libraries,
  list_watchlist,
  save_watchlist_entry,
  search_collection_choices,
  update_collection,
  type Api,
} from "@foxytail/sdk";
import type {
  ChoiceKind,
  Library,
  Collection,
  CollectionChoice,
  CollectionTarget,
  CollectionEntry,
  CollectionAction,
  WatchlistKind,
  WatchlistPage,
  WatchlistSort,
  WatchlistTarget,
} from "@foxytail/contracts";
import type { PosterIcon } from "./catalog.ts";

export type WatchlistFilter = {
  kind: WatchlistKind | "";
  query: string;
  available: boolean;
  sort: WatchlistSort;
};

type State = {
  libraries: Library[];
  library: string;
  collections: Collection[];
  selected: Collection | null;
  entries: CollectionEntry[];
  choices: CollectionChoice[];
  choicesRequested: boolean;
  watchlist: WatchlistPage["items"];
  collectionCursor: string | null;
  entryCursor: string | null;
  choiceCursor: string | null;
  watchlistCursor: string | null;
  watchlistFilter: WatchlistFilter;
  query: string;
  choiceKind: ChoiceKind;
  busy: boolean;
  loading: boolean;
  failed: boolean;
};
const empty = (): State => ({
  libraries: [],
  library: "",
  collections: [],
  selected: null,
  entries: [],
  choices: [],
  choicesRequested: false,
  watchlist: [],
  collectionCursor: null,
  entryCursor: null,
  choiceCursor: null,
  watchlistCursor: null,
  watchlistFilter: { kind: "", query: "", available: false, sort: "added" },
  query: "",
  choiceKind: "movie",
  busy: false,
  loading: false,
  failed: false,
});
export function collectionTargetKey(target: CollectionTarget) {
  return `${target.type}:${target.id}`;
}
export function collectionChoiceLabel(choice: CollectionChoice) {
  return choice.year ? `${choice.title} (${choice.year})` : choice.title;
}
export function collectionChoiceIcon(choice: CollectionChoice): PosterIcon {
  if (choice.target.type === "series") return "series";
  if (choice.target.type === "release" || choice.kind === "music") return "music";
  if (["book", "children", "comic", "manga"].includes(choice.kind)) return "book";
  return "movies";
}
export function collectionHue(name: string) {
  return Array.from(name).reduce(
    (hash, character) => (hash * 31 + character.charCodeAt(0)) % 360,
    7,
  );
}
export function watchlistTarget(target: CollectionTarget): WatchlistTarget | null {
  return target.type === "movie" || target.type === "series" ? target : null;
}
export function collectionChoiceKinds(library: Library | undefined): ChoiceKind[] {
  const holds = (...kinds: string[]) =>
    !library || kinds.some((kind) => library.kinds.includes(kind));
  return [
    ...(holds("movie") ? (["movie"] as const) : []),
    ...(holds("series", "anime") ? (["series"] as const) : []),
    ...(holds("music") ? (["music"] as const) : []),
    ...(holds("book", "children", "comic", "manga") ? (["book"] as const) : []),
    ...(holds("adult") ? (["adult"] as const) : []),
  ];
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
  private collectionPage(cursor?: string) {
    return list_collections(this.api, { libraryId: this.state.library || undefined, cursor });
  }
  private watchlistPage(cursor?: string) {
    const { kind, query, available, sort } = this.state.watchlistFilter;
    return list_watchlist(this.api, {
      libraryId: this.state.library || undefined,
      kind: kind || undefined,
      query: query.trim() || undefined,
      available: available || undefined,
      sort,
      cursor,
    });
  }
  private choicePage(cursor?: string) {
    return search_collection_choices(this.api, {
      libraryId: this.state.selected?.libraryId ?? (this.state.library || undefined),
      kind: this.state.choiceKind,
      query: this.state.query,
      cursor,
    });
  }
  private async reloadCollections(generation: number) {
    const collections = await this.collectionPage();
    if (generation === this.generation)
      this.publish({
        collections: collections.items,
        collectionCursor: collections.nextCursor ?? null,
      });
  }
  refresh() {
    this.generation++;
    this.publish({
      selected: null,
      entries: [],
      choices: [],
      choicesRequested: false,
      entryCursor: null,
      choiceCursor: null,
    });
    return this.load(async (generation) => {
      const [libraries, collections, watchlist] = await Promise.all([
        allPages((query) => list_libraries(this.api, query)),
        this.collectionPage(),
        this.watchlistPage(),
      ]);
      if (generation === this.generation)
        this.publish({
          libraries,
          collections: collections.items,
          collectionCursor: collections.nextCursor ?? null,
          watchlist: watchlist.items,
          watchlistCursor: watchlist.nextCursor ?? null,
        });
    });
  }
  async reloadWatchlist() {
    const generation = this.generation;
    const loaded = this.state.watchlist.length;
    const watchlist: WatchlistPage["items"] = [];
    let cursor: string | undefined;
    do {
      const page = await this.watchlistPage(cursor);
      watchlist.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor && watchlist.length < loaded);
    if (generation === this.generation)
      this.publish({ watchlist, watchlistCursor: cursor ?? null });
  }
  filter(library: string) {
    this.state = {
      ...empty(),
      libraries: this.state.libraries,
      library,
      watchlistFilter: this.state.watchlistFilter,
      choiceKind: this.state.choiceKind,
    };
    return this.refresh();
  }
  filterWatchlist({ library, ...patch }: Partial<WatchlistFilter> & { library?: string }) {
    const watchlistFilter = { ...this.state.watchlistFilter, ...patch };
    if (library !== undefined && library !== this.state.library) {
      this.state = { ...this.state, watchlistFilter };
      return this.filter(library);
    }
    this.generation++;
    this.publish({ watchlistFilter });
    return this.load(async (generation) => {
      const page = await this.watchlistPage();
      if (generation === this.generation)
        this.publish({ watchlist: page.items, watchlistCursor: page.nextCursor ?? null });
    });
  }
  private async collectionEntries(id: string, rows: number) {
    let {
      items: entries,
      nextCursor: cursor,
      collection,
    } = await list_collection_entries(this.api, { id });
    while (cursor && entries.length < rows) {
      const page = await list_collection_entries(
        this.api,
        { id },
        { revision: collection.revision, cursor },
      );
      entries = [...entries, ...page.items];
      cursor = page.nextCursor;
    }
    return { collection, entries, cursor };
  }
  async select(id: string) {
    this.generation++;
    const reloading = id === this.state.selected?.id;
    const loaded = reloading ? this.state.entries.length : 0;
    if (!reloading)
      this.publish({
        selected: null,
        entries: [],
        entryCursor: null,
        choices: [],
        choicesRequested: false,
        choiceCursor: null,
      });
    if (!id) return;
    await this.load(async (generation) => {
      const { collection, entries, cursor } = await this.collectionEntries(id, loaded);
      if (generation !== this.generation) return;
      this.publish({
        selected: collection,
        entries,
        entryCursor: cursor ?? null,
        collections: this.state.collections.map((listed) =>
          listed.id === id ? collection : listed,
        ),
      });
    });
  }
  search(query: string, kind = this.state.choiceKind) {
    this.generation++;
    this.publish({
      query,
      choiceKind: kind,
      choices: [],
      choicesRequested: true,
      choiceCursor: null,
    });
    return this.load(async (generation) => {
      const page = await this.choicePage();
      if (generation === this.generation)
        this.publish({ choices: page.items, choiceCursor: page.nextCursor ?? null });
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
  create(name: string, library: string) {
    return this.mutation(async (generation) => {
      const collection = await create_collection(this.api, {
        libraryId: library,
        name: name.trim(),
      });
      if (generation !== this.generation) return;
      const selecting = this.select(collection.id);
      await Promise.all([selecting, this.reloadCollections(this.generation)]);
    });
  }
  rename(name: string, target = this.state.selected) {
    if (!target) return Promise.resolve();
    return this.mutation(async (generation) => {
      const saved = await update_collection(
        this.api,
        { id: target.id },
        { revision: target.revision, name: name.trim() },
      );
      if (generation === this.generation) {
        if (this.state.selected?.id === saved.id) this.publish({ selected: saved });
        await this.reloadCollections(generation);
      }
    });
  }
  delete(target = this.state.selected) {
    if (!target) return Promise.resolve();
    return this.mutation(async (generation) => {
      await delete_collection(this.api, { id: target.id }, { revision: target.revision });
      if (generation === this.generation) await this.refresh();
    });
  }
  edit(action: CollectionAction) {
    const selected = this.state.selected;
    if (!selected) return Promise.resolve();
    return this.mutation(async (generation) => {
      await change_collection_entries(
        this.api,
        { id: selected.id },
        { revision: selected.revision, action },
      );
      if (generation === this.generation) await this.select(selected.id);
    });
  }
  watch(target: WatchlistTarget, saved: boolean) {
    return this.mutation(async (generation) => {
      await save_watchlist_entry(this.api, { target, saved });
      if (generation !== this.generation) return;
      const key = collectionTargetKey(target);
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
      await this.reloadWatchlist();
    });
  }
  more(kind: "collections" | "entries" | "choices" | "watchlist") {
    if (this.state.loading || this.state.busy) return Promise.resolve();
    return this.load(async (generation) => {
      if (kind === "entries") {
        const { selected, entryCursor } = this.state;
        if (!selected || !entryCursor) return;
        const page = await list_collection_entries(
          this.api,
          { id: selected.id },
          { revision: selected.revision, cursor: entryCursor },
        );
        if (generation === this.generation) {
          if (page.nextCursor === entryCursor) throw new Error("Refresh the collection.");
          this.publish({
            entries: [...this.state.entries, ...page.items],
            entryCursor: page.nextCursor ?? null,
          });
        }
      } else if (kind === "choices") {
        const cursor = this.state.choiceCursor;
        if (!cursor) return;
        const page = await this.choicePage(cursor);
        if (generation === this.generation) {
          if (page.nextCursor === cursor) throw new Error("Refresh the search.");
          this.publish({
            choices: [...this.state.choices, ...page.items],
            choiceCursor: page.nextCursor ?? null,
          });
        }
      } else if (kind === "collections") {
        const cursor = this.state.collectionCursor;
        if (!cursor) return;
        const page = await this.collectionPage(cursor);
        if (generation === this.generation) {
          if (page.nextCursor === cursor) throw new Error("Refresh collections.");
          this.publish({
            collections: [...this.state.collections, ...page.items],
            collectionCursor: page.nextCursor ?? null,
          });
        }
      } else {
        const cursor = this.state.watchlistCursor;
        if (!cursor) return;
        const page = await this.watchlistPage(cursor);
        if (generation === this.generation) {
          if (page.nextCursor === cursor) throw new Error("Refresh the watchlist.");
          this.publish({
            watchlist: [...this.state.watchlist, ...page.items],
            watchlistCursor: page.nextCursor ?? null,
          });
        }
      }
    });
  }
}
