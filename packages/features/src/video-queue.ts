import type {
  TelevisionEpisode,
  VideoQueue as Queue,
  VideoQueuePlayback,
} from "@foxytail/contracts";
import {
  attach_video_queue,
  claim_video_queue,
  get_item,
  get_video_queue,
  navigate_video_queue,
  set_video_queue,
  type Api,
} from "@foxytail/sdk";

export type VideoQueuePlayer = { lease: string; queue: string; generation: number };
export type VideoQueueStart = {
  startEpisodeId?: string;
  order?: "aired" | "absolute";
  orderId?: string;
  shuffle?: boolean;
};
type Snapshot = { queue: Queue | null; busy: boolean };

export function startFromEpisode(
  order: string,
  episode: Pick<TelevisionEpisode, "id">,
): VideoQueueStart {
  return order === "aired" || order === "absolute"
    ? { startEpisodeId: episode.id, order }
    : { startEpisodeId: episode.id, orderId: order };
}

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
      const queue = await get_video_queue(this.api);
      if (generation === this.generation) this.publish({ queue });
    });
  }
  private assertPlayer(player: VideoQueuePlayer) {
    if (player !== this.player || player.generation !== this.generation)
      throw new Error("Playback changed. Play the queue again.");
    const queue = this.state.queue;
    if (!queue || queue.id !== player.queue) throw new Error("Refresh the episode queue.");
    return { queueId: player.queue, leaseId: player.lease, revision: queue.revision };
  }
  private async item(playback: VideoQueuePlayback, generation: number) {
    if (generation !== this.generation) return null;
    this.publish({ queue: playback.queue });
    if (!playback.itemId) return null;
    const item = await get_item(this.api, { id: playback.itemId });
    if (generation !== this.generation) return null;
    if (!this.player || this.player.lease !== playback.leaseId)
      this.player = { lease: playback.leaseId, queue: playback.queue.id!, generation };
    return { item: { ...item, position: item.watched ? 0 : item.position }, player: this.player };
  }
  start(series?: string, from?: VideoQueueStart) {
    this.stop();
    return this.serialize(async (generation) => {
      let queue = await get_video_queue(this.api);
      if (generation !== this.generation) return null;
      if (series)
        queue = await set_video_queue(this.api, {
          revision: queue.revision,
          seriesId: series,
          ...from,
        });
      if (generation !== this.generation) return null;
      this.publish({ queue });
      if (!queue.id || queue.status === "complete" || queue.status === "blocked") return null;
      const playback = await claim_video_queue(this.api, {
        queueId: queue.id,
        revision: queue.revision,
      });
      return this.item(playback, generation);
    });
  }
  attach(player: VideoQueuePlayer, session: string) {
    return this.serialize(async (generation) => {
      const queue = await attach_video_queue(this.api, {
        control: this.assertPlayer(player),
        playbackSessionId: session,
      });
      this.assertPlayer(player);
      if (generation === this.generation) this.publish({ queue });
    });
  }
  advance(player: VideoQueuePlayer, direction: 1 | -1, completed = false) {
    return this.serialize(async (generation) => {
      const playback = await navigate_video_queue(this.api, {
        control: this.assertPlayer(player),
        direction,
        completed,
      });
      this.assertPlayer(player);
      return this.item(playback, generation);
    });
  }
}
