import type {
  Item,
  Library,
  Playlist,
  PlaylistSummary,
  SmartPlaylistRules,
} from "@foxytail/contracts";
import {
  type Api,
  catalog_libraries,
  music_create_playlist,
  music_delete_playlist,
  music_playlist,
  music_playlists,
  music_update_playlist,
} from "@foxytail/sdk";
import { Catalog } from "./catalog.ts";

interface PlaylistState {
  tracks: Item[];
  playlists: PlaylistSummary[];
  playlistSearch: string;
  playlistQuery: string;
  playlistLoading: boolean;
  playlistNextCursor: string | null;
  playlistHasPrevious: boolean;
  libraries: Library[];
  librariesLoaded: boolean;
  librariesLoading: boolean;
  selectedId: string;
  selected: Playlist | null;
  loading: boolean;
  busy: boolean;
  trackLoading: boolean;
  nextCursor: string | null;
}

export class Playlists {
  private state: PlaylistState = {
    tracks: [],
    playlists: [],
    playlistSearch: "",
    playlistQuery: "",
    playlistLoading: false,
    playlistNextCursor: null,
    playlistHasPrevious: false,
    libraries: [],
    librariesLoaded: false,
    librariesLoading: false,
    selectedId: "",
    selected: null,
    loading: false,
    busy: false,
    trackLoading: false,
    nextCursor: null,
  };
  private generation = 0;
  private catalog: Catalog;
  private selection = 0;
  private refreshGeneration = 0;
  private playlistPages: (string | undefined)[] = [undefined];
  private listeners = new Set<() => void>();
  private api: Api;

  constructor(api: Api) {
    this.api = api.sessionClient();
    this.catalog = new Catalog(this.api);
    this.catalog.subscribe(() => {
      const catalog = this.catalog.getSnapshot();
      this.publish({
        tracks: catalog.items.filter((item) => !item.protected),
        trackLoading: catalog.loading,
        nextCursor: catalog.nextCursor,
      });
    });
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  private publish(change: Partial<PlaylistState>) {
    this.state = { ...this.state, ...change };
    this.listeners.forEach((listener) => listener());
  }

  async refresh() {
    await Promise.all([
      this.catalog.refresh({ section: "music" }),
      this.readPlaylistPage(this.state.playlistQuery, [undefined]),
    ]);
  }

  private async readPlaylistPage(query: string, pages: (string | undefined)[]) {
    const generation = this.generation;
    const refresh = ++this.refreshGeneration;
    this.publish({ playlistLoading: true });
    try {
      const page = await music_playlists(this.api, { query, cursor: pages.at(-1), limit: 50 });
      if (generation === this.generation && refresh === this.refreshGeneration) {
        this.playlistPages = pages;
        this.publish({
          playlists: page.items,
          playlistQuery: query,
          playlistNextCursor: page.next_cursor ?? null,
          playlistHasPrevious: pages.length > 1,
        });
      }
    } catch (error) {
      if (generation === this.generation && refresh === this.refreshGeneration) throw error;
    } finally {
      if (generation === this.generation && refresh === this.refreshGeneration)
        this.publish({ playlistLoading: false });
    }
  }

  setPlaylistSearch(value: string) {
    this.publish({ playlistSearch: value });
  }

  searchPlaylists() {
    if (this.state.busy) return Promise.resolve();
    return this.readPlaylistPage(this.state.playlistSearch.trim(), [undefined]);
  }

  nextPlaylists() {
    const { busy, playlistLoading, playlistNextCursor, playlistQuery } = this.state;
    if (busy || playlistLoading || !playlistNextCursor) return Promise.resolve();
    return this.readPlaylistPage(playlistQuery, [...this.playlistPages, playlistNextCursor]);
  }

  previousPlaylists() {
    if (this.state.busy || this.state.playlistLoading || this.playlistPages.length < 2)
      return Promise.resolve();
    return this.readPlaylistPage(this.state.playlistQuery, this.playlistPages.slice(0, -1));
  }

  moreTracks() {
    return this.catalog.more();
  }

  async loadLibraries() {
    if (this.state.librariesLoading) return;
    const generation = this.generation;
    this.publish({ librariesLoading: true });
    try {
      const libraries = await catalog_libraries(this.api);
      if (generation === this.generation)
        this.publish({
          libraries: libraries.filter(
            (library) => library.kinds.includes("music") && !library.protected && library.available,
          ),
          librariesLoaded: true,
        });
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ librariesLoading: false });
    }
  }

  clear() {
    this.generation++;
    this.refreshGeneration++;
    this.selection++;
    this.catalog.clear();
    this.playlistPages = [undefined];
    this.publish({
      playlists: [],
      playlistSearch: "",
      playlistQuery: "",
      playlistLoading: false,
      playlistNextCursor: null,
      playlistHasPrevious: false,
      libraries: [],
      librariesLoaded: false,
      librariesLoading: false,
      selectedId: "",
      selected: null,
      busy: false,
      loading: false,
    });
  }

  async select(id: string) {
    if (this.state.busy) return;
    return this.readSelection(id);
  }

  private async readSelection(id: string) {
    const generation = ++this.selection;
    this.publish({ selectedId: id, selected: null, loading: Boolean(id) });
    if (!id) return;
    try {
      const selected = await music_playlist(this.api, { id });
      if (generation === this.selection) this.publish({ selected });
    } catch (error) {
      if (generation === this.selection) throw error;
    } finally {
      if (generation === this.selection) this.publish({ loading: false });
    }
  }

  private async mutate(work: (generation: number) => Promise<void>) {
    if (this.state.busy) return;
    const generation = this.generation;
    this.publish({ busy: true });
    try {
      await work(generation);
    } catch (error) {
      if (generation === this.generation) throw error;
    } finally {
      if (generation === this.generation) this.publish({ busy: false });
    }
  }

  create(name: string, rules?: SmartPlaylistRules) {
    const snapshot = rules && {
      ...rules,
      conditions: rules.conditions.map((condition) => ({ ...condition })),
    };
    return this.mutate(async (generation) => {
      const created = await music_create_playlist(this.api, {
        name: name.trim(),
        definition: snapshot ? { kind: "smart", rules: snapshot } : { kind: "manual", items: [] },
      });
      if (generation !== this.generation) return;
      await this.refresh();
      if (generation === this.generation) await this.readSelection(created.id);
    });
  }

  private update(items: string[]) {
    const selected = this.state.selected;
    if (!selected || this.state.loading) return Promise.resolve();
    if (selected.kind !== "manual")
      return Promise.reject(new Error("Edit the playlist rules to change its tracks."));
    return this.mutate(async (generation) => {
      await music_update_playlist(
        this.api,
        { id: selected.id },
        {
          revision: selected.revision,
          name: selected.name,
          definition: { kind: "manual", items },
        },
      );
      if (generation !== this.generation) return;
      const saved = await music_playlist(this.api, { id: selected.id });
      if (generation === this.generation) this.publish({ selected: saved });
    });
  }

  saveRules(name: string, rules: SmartPlaylistRules) {
    const selected = this.state.selected;
    if (!selected || this.state.loading) return Promise.resolve();
    if (selected.kind !== "smart")
      return Promise.reject(new Error("This playlist uses a manual track list."));
    const snapshot = {
      ...rules,
      conditions: rules.conditions.map((condition) => ({ ...condition })),
    };
    return this.mutate(async (generation) => {
      await music_update_playlist(
        this.api,
        { id: selected.id },
        {
          revision: selected.revision,
          name: name.trim(),
          definition: { kind: "smart", rules: snapshot },
        },
      );
      if (generation !== this.generation) return;
      await this.readSelection(selected.id);
      if (generation === this.generation) await this.refresh();
    });
  }

  add(id: string) {
    const items = this.state.selected?.items ?? [];
    if (items.some((item) => item.id === id)) return Promise.resolve();
    return this.update([...items.map((item) => item.id), id]);
  }

  remove(id: string) {
    return this.update(
      (this.state.selected?.items ?? []).filter((item) => item.id !== id).map((item) => item.id),
    );
  }

  delete() {
    const selected = this.state.selected;
    if (!selected || this.state.loading) return Promise.resolve();
    return this.mutate(async (generation) => {
      await music_delete_playlist(this.api, { id: selected.id }, { revision: selected.revision });
      if (generation !== this.generation) return;
      ++this.selection;
      this.publish({ selectedId: "", selected: null });
      await this.refresh();
    });
  }
}
