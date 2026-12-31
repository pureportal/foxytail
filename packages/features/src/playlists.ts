import type {
  Item,
  Library,
  Playlist,
  PlaylistSummary,
  SmartPlaylistRules,
} from "@foxytail/contracts";
import {
  type Api,
  allPages,
  list_libraries,
  create_playlist,
  delete_playlist,
  get_playlist,
  list_playlists,
  update_playlist,
} from "@foxytail/sdk";
import { Catalog } from "./catalog.ts";

const playlistPageSize = 50;

interface PlaylistState {
  tracks: Item[];
  playlists: PlaylistSummary[];
  playlistSearch: string;
  playlistQuery: string;
  playlistLoading: boolean;
  playlistFailed: boolean;
  playlistNextCursor: string | null;
  playlistSearchable: boolean;
  libraries: Library[];
  librariesLoaded: boolean;
  librariesLoading: boolean;
  selectedId: string;
  selected: Playlist | null;
  loading: boolean;
  failed: boolean;
  busy: boolean;
  trackLoading: boolean;
  trackFailed: boolean;
  nextCursor: string | null;
}

export class Playlists {
  private state: PlaylistState = {
    tracks: [],
    playlists: [],
    playlistSearch: "",
    playlistQuery: "",
    playlistLoading: false,
    playlistFailed: false,
    playlistNextCursor: null,
    playlistSearchable: false,
    libraries: [],
    librariesLoaded: false,
    librariesLoading: false,
    selectedId: "",
    selected: null,
    loading: false,
    failed: false,
    busy: false,
    trackLoading: false,
    trackFailed: false,
    nextCursor: null,
  };
  private generation = 0;
  private catalog: Catalog;
  private selection = 0;
  private refreshGeneration = 0;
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
        trackFailed: catalog.failed,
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
    await Promise.all([this.catalog.refresh({ section: "music" }), this.reloadPlaylists()]);
  }

  private async readPlaylists(
    query: string,
    read: () => Promise<Pick<PlaylistState, "playlists" | "playlistNextCursor">>,
  ) {
    const generation = this.generation;
    const refresh = ++this.refreshGeneration;
    this.publish({ playlistLoading: true, playlistFailed: false });
    try {
      const { playlists, playlistNextCursor } = await read();
      if (generation === this.generation && refresh === this.refreshGeneration)
        this.publish({
          playlists,
          playlistQuery: query,
          playlistNextCursor,
          playlistSearchable:
            query !== "" || playlistNextCursor !== null || playlists.length > playlistPageSize,
        });
    } catch (error) {
      if (generation !== this.generation || refresh !== this.refreshGeneration) return;
      this.publish({ playlistFailed: true });
      throw error;
    } finally {
      if (generation === this.generation && refresh === this.refreshGeneration)
        this.publish({ playlistLoading: false });
    }
  }

  private reloadPlaylists(query = this.state.playlistQuery, rows = this.state.playlists.length) {
    return this.readPlaylists(query, async () => {
      const playlists: PlaylistSummary[] = [];
      let cursor: string | undefined;
      do {
        const page = await list_playlists(this.api, { query, cursor, limit: playlistPageSize });
        playlists.push(...page.items);
        cursor = page.nextCursor ?? undefined;
      } while (cursor && playlists.length < rows);
      return { playlists, playlistNextCursor: cursor ?? null };
    });
  }

  setPlaylistSearch(value: string) {
    this.publish({ playlistSearch: value });
  }

  searchPlaylists() {
    if (this.state.busy) return Promise.resolve();
    return this.reloadPlaylists(this.state.playlistSearch.trim(), 0);
  }

  morePlaylists() {
    const { busy, playlistLoading, playlistNextCursor: cursor, playlistQuery: query } = this.state;
    if (busy || playlistLoading || !cursor) return Promise.resolve();
    return this.readPlaylists(query, async () => {
      const page = await list_playlists(this.api, { query, cursor, limit: playlistPageSize });
      return {
        playlists: [...this.state.playlists, ...page.items],
        playlistNextCursor: page.nextCursor ?? null,
      };
    });
  }

  moreTracks() {
    return this.catalog.more();
  }

  async loadLibraries() {
    if (this.state.librariesLoading) return;
    const generation = this.generation;
    this.publish({ librariesLoading: true });
    try {
      const libraries = await allPages((query) => list_libraries(this.api, query));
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
    this.publish({
      playlists: [],
      playlistSearch: "",
      playlistQuery: "",
      playlistLoading: false,
      playlistFailed: false,
      playlistNextCursor: null,
      playlistSearchable: false,
      libraries: [],
      librariesLoaded: false,
      librariesLoading: false,
      selectedId: "",
      selected: null,
      busy: false,
      loading: false,
      failed: false,
    });
  }

  async select(id: string) {
    if (this.state.busy) return;
    return this.readSelection(id);
  }

  private async readSelection(id: string) {
    const generation = ++this.selection;
    const { selected } = this.state;
    this.publish({
      selectedId: id,
      selected: selected?.id === id ? selected : null,
      loading: Boolean(id),
      failed: false,
    });
    if (!id) return;
    try {
      const selected = await get_playlist(this.api, { id });
      if (generation === this.selection) this.publish({ selected });
    } catch (error) {
      if (generation !== this.selection) return;
      this.publish({ failed: true });
      throw error;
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
      const created = await create_playlist(this.api, {
        name: name.trim(),
        definition: snapshot ? { kind: "smart", rules: snapshot } : { kind: "manual", items: [] },
      });
      if (generation !== this.generation) return;
      await this.refresh();
      if (generation === this.generation) await this.readSelection(created.id);
    });
  }

  async trackIds(id: string) {
    const playlist = await get_playlist(this.api, { id });
    if (playlist.hasMore) throw new Error("Add rules to reduce this playlist to 10,000 tracks.");
    if (!playlist.items.length) throw new Error("This playlist has no tracks.");
    return playlist.items.map((item) => item.id);
  }

  private update(change: { name?: string; items?: string[] }) {
    const selected = this.state.selected;
    if (!selected || this.state.loading) return Promise.resolve();
    if (selected.kind !== "manual")
      return Promise.reject(new Error("Edit the playlist rules to change its tracks."));
    return this.mutate(async (generation) => {
      await update_playlist(
        this.api,
        { id: selected.id },
        {
          revision: selected.revision,
          name: change.name ?? selected.name,
          definition: {
            kind: "manual",
            items: change.items ?? selected.items.map((item) => item.id),
          },
        },
      );
      if (generation !== this.generation) return;
      const saved = await get_playlist(this.api, { id: selected.id });
      if (generation === this.generation)
        this.publish({
          selected: saved,
          playlists: this.state.playlists.map((playlist) =>
            playlist.id === saved.id
              ? { ...playlist, name: saved.name, revision: saved.revision }
              : playlist,
          ),
        });
    });
  }

  async findManual(name: string) {
    const page = await list_playlists(this.api, {
      query: name.trim(),
      limit: playlistPageSize,
    });
    return page.items.filter((playlist) => playlist.kind === "manual");
  }

  addTo(target: { id: string } | { name: string }, tracks: string[]) {
    return this.mutate(async (generation) => {
      if ("name" in target)
        await create_playlist(this.api, {
          name: target.name.trim(),
          definition: { kind: "manual", items: tracks },
        });
      else {
        const playlist = await get_playlist(this.api, { id: target.id });
        const items = playlist.items.map((item) => item.id);
        const added = tracks.filter((track) => !items.includes(track));
        if (!added.length) return;
        await update_playlist(
          this.api,
          { id: target.id },
          {
            revision: playlist.revision,
            name: playlist.name,
            definition: { kind: "manual", items: [...items, ...added] },
          },
        );
      }
      if (generation !== this.generation) return;
      const { selectedId } = this.state;
      await Promise.all([
        this.reloadPlaylists(),
        "id" in target && target.id === selectedId ? this.readSelection(selectedId) : undefined,
      ]);
    });
  }

  rename(name: string) {
    return this.update({ name: name.trim() });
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
      await update_playlist(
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
    return this.update({ items: [...items.map((item) => item.id), id] });
  }

  remove(id: string) {
    return this.update({
      items: (this.state.selected?.items ?? [])
        .filter((item) => item.id !== id)
        .map((item) => item.id),
    });
  }

  move(id: string, by: -1 | 1) {
    const items = (this.state.selected?.items ?? []).map((item) => item.id);
    const from = items.indexOf(id);
    const to = from + by;
    if (from < 0 || to < 0 || to >= items.length) return Promise.resolve();
    items.splice(to, 0, ...items.splice(from, 1));
    return this.update({ items });
  }

  delete(target: Pick<PlaylistSummary, "id" | "revision">) {
    return this.mutate(async (generation) => {
      await delete_playlist(this.api, { id: target.id }, { revision: target.revision });
      if (generation !== this.generation) return;
      if (this.state.selectedId === target.id) {
        ++this.selection;
        this.publish({ selectedId: "", selected: null });
      }
      await this.refresh();
    });
  }
}
