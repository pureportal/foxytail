import type { Item, VideoQueue as Queue, VideoQueuePlayback } from "@foxytail/contracts";
import type { Api } from "@foxytail/sdk";

export type VideoQueuePlayer = { lease: string; queue: string; generation: number };
export type VideoQueueStart = {
  start_episode_id: string;
  order?: "aired" | "absolute";
  order_id?: string;
};
type Snapshot = { queue: Queue | null; busy: boolean };
const route = "/api/v1/television/queue";

export class VideoQueue {
  private state: Snapshot = { queue: null, busy: false };
  private listeners = new Set<() => void>();
  private pending: Promise<unknown> = Promise.resolve();
  private generation = 0;
  private player: VideoQueuePlayer | null = null;
  private api: Api;

  constructor(api: Api) {
    this.api = api.sessionClient();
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
  private serialize<T>(work: (generation: number) => Promise<T>): Promise<T> {
    const generation = this.generation;
    const result = this.pending.then(async () => {
      if (generation !== this.generation)
        throw new Error("Playback changed. Play the queue again.");
      this.publish({ busy: true });
      try {
        return await work(generation);
      } finally {
        if (generation === this.generation) this.publish({ busy: false });
      }
    });
    this.pending = result.catch(() => {});
    return result;
  }
  clear() {
    this.generation++;
    this.player = null;
    this.publish({ queue: null, busy: false });
  }
  stop() {
    this.generation++;
    this.player = null;
    this.publish({ busy: false });
  }
  restore() {
    return this.serialize(async (generation) => {
      const queue = await this.api.request<Queue>(route);
      if (generation === this.generation) this.publish({ queue });
    });
  }
  private assertPlayer(player: VideoQueuePlayer) {
    if (player !== this.player || player.generation !== this.generation)
      throw new Error("Playback changed. Play the queue again.");
    const queue = this.state.queue;
    if (!queue || queue.id !== player.queue) throw new Error("Refresh the episode queue.");
    return { queue_id: player.queue, lease_id: player.lease, revision: queue.revision };
  }
  private async item(playback: VideoQueuePlayback, generation: number) {
    if (generation !== this.generation) return null;
    this.publish({ queue: playback.queue });
    if (!playback.item_id) return null;
    const item = await this.api.request<Item>(
      `/api/v1/items/${encodeURIComponent(playback.item_id)}`,
    );
    if (generation !== this.generation) return null;
    if (!this.player || this.player.lease !== playback.lease_id)
      this.player = { lease: playback.lease_id, queue: playback.queue.id!, generation };
    return { item: { ...item, position: item.watched ? 0 : item.position }, player: this.player };
  }
  start(series?: string, from?: VideoQueueStart) {
    this.stop();
    return this.serialize(async (generation) => {
      let queue = await this.api.request<Queue>(route);
      if (generation !== this.generation) return null;
      if (series)
        queue = await this.api.request<Queue>(route, "PUT", {
          revision: queue.revision,
          series_id: series,
          ...from,
        });
      if (generation !== this.generation) return null;
      this.publish({ queue });
      if (!queue.id || queue.status === "complete" || queue.status === "blocked") return null;
      const playback = await this.api.request<VideoQueuePlayback>(`${route}/claim`, "POST", {
        queue_id: queue.id,
        revision: queue.revision,
      });
      return this.item(playback, generation);
    });
  }
  attach(player: VideoQueuePlayer, session: string) {
    return this.serialize(async (generation) => {
      const queue = await this.api.request<Queue>(`${route}/attach`, "POST", {
        control: this.assertPlayer(player),
        playback_session_id: session,
      });
      this.assertPlayer(player);
      if (generation === this.generation) this.publish({ queue });
    });
  }
  advance(player: VideoQueuePlayer, direction: 1 | -1, completed = false) {
    return this.serialize(async (generation) => {
      const playback = await this.api.request<VideoQueuePlayback>(`${route}/navigate`, "POST", {
        control: this.assertPlayer(player),
        direction,
        completed,
      });
      this.assertPlayer(player);
      return this.item(playback, generation);
    });
  }
}
