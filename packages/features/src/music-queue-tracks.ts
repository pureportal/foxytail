import type { Item } from "@foxytail/contracts";
import { list_music_queue_tracks, type Api } from "@foxytail/sdk";
import type { MusicQueue } from "./music-queue.ts";

type Snapshot = {
  start: number;
  tracks: Item[];
  loading: boolean;
  nextCursor: string | null;
};

const pageSize = 50;
const pageLimit = 100;

export class MusicQueueTracks {
  private state: Snapshot = { start: 0, tracks: [], loading: false, nextCursor: null };
  private listeners = new Set<() => void>();
  private generation = 0;
  private api: Api;
  private queue: MusicQueue;

  constructor(api: Api, queue: MusicQueue) {
    this.api = api;
    this.queue = queue;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(patch: Partial<Snapshot>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  refresh() {
    const { items, position } = this.queue.getSnapshot().queue;
    if (!items.length) {
      this.generation++;
      this.publish({ start: 0, tracks: [], loading: false, nextCursor: null });
      return Promise.resolve();
    }
    if (this.lists(items, position)) return Promise.resolve();
    const shown = Math.min(pageLimit, Math.max(pageSize, this.state.tracks.length));
    return this.read(position, [], { limit: shown });
  }

  private lists(items: readonly string[], position: number) {
    const { start, tracks } = this.state;
    return (
      position >= start &&
      position < start + tracks.length &&
      tracks.every((track, index) => track.id === items[start + index])
    );
  }

  more() {
    const { start, tracks, loading, nextCursor } = this.state;
    if (loading || !nextCursor) return Promise.resolve();
    return this.read(start, tracks, { cursor: nextCursor, limit: pageSize });
  }

  private async read(start: number, known: Item[], page: { cursor?: string; limit: number }) {
    const generation = ++this.generation;
    this.publish({ loading: true });
    try {
      const { items, nextCursor } = await list_music_queue_tracks(this.api, page);
      if (generation !== this.generation) return;
      this.publish({ start, tracks: [...known, ...items], nextCursor });
    } finally {
      if (generation === this.generation) this.publish({ loading: false });
    }
  }
}
