import type { MusicQueue as Queue } from "@foxytail/contracts";
import { get_music_queue, set_music_queue, navigate_music_queue, type Api } from "@foxytail/sdk";

type Repeat = "off" | "all" | "one";
type Snapshot = { queue: Queue; busy: boolean; loaded: boolean };
const emptyQueue = (): Queue => ({
  revision: 0,
  items: [],
  position: 0,
  repeatMode: "off",
  shuffle: false,
});

export class MusicQueue {
  private state: Snapshot = { queue: emptyQueue(), busy: false, loaded: false };
  private listeners = new Set<() => void>();
  private pending: Promise<unknown> = Promise.resolve();
  private operations = 0;
  private api: Api;

  constructor(api: Api) {
    this.api = api;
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

  private serialize<T>(work: () => Promise<T>, showBusy = true): Promise<T> {
    if (showBusy) {
      this.operations++;
      this.publish({ busy: true });
    }
    const result = this.pending.then(work);
    this.pending = result.catch(() => {});
    return result.finally(() => {
      if (showBusy) {
        this.operations--;
        this.publish({ busy: this.operations > 0 });
      }
    });
  }

  restore({ background = false }: { background?: boolean } = {}) {
    return this.serialize(async () => {
      this.publish({ queue: await get_music_queue(this.api), loaded: true });
    }, !background);
  }

  private async persist(queue: Queue) {
    const { updatedAt: _, ...input } = queue;
    const saved = await set_music_queue(this.api, input);
    this.publish({ queue: saved, loaded: true });
    return saved.items[saved.position] ?? null;
  }

  replace(items: string[], position = 0) {
    return this.serialize(() =>
      this.persist({
        ...emptyQueue(),
        revision: this.state.queue.revision,
        items: [...items],
        position,
      }),
    );
  }

  enqueue(ids: string[]) {
    return this.serialize(() => {
      const queue = this.state.queue;
      return this.persist({ ...queue, items: [...queue.items, ...ids] });
    });
  }

  enqueueNext(ids: string[]) {
    return this.serialize(() => {
      const { items, position, ...queue } = this.state.queue;
      const next = items.length ? position + 1 : 0;
      return this.persist({
        ...queue,
        position,
        items: [...items.slice(0, next), ...ids, ...items.slice(next)],
      });
    });
  }

  playNext(index: number) {
    return this.serialize(() => {
      const { items, position, ...queue } = this.state.queue;
      if (index === position) return Promise.resolve(items[position] ?? null);
      const current = index < position ? position - 1 : position;
      const others = items.filter((_, entry) => entry !== index);
      return this.persist({
        ...queue,
        position: current,
        items: [...others.slice(0, current + 1), items[index]!, ...others.slice(current + 1)],
      });
    });
  }

  remove(index: number) {
    return this.serialize(() => {
      const { items, position, ...queue } = this.state.queue;
      const remaining = items.filter((_, entry) => entry !== index);
      const current = index < position ? position - 1 : position;
      return this.persist({
        ...queue,
        items: remaining,
        position: Math.max(0, Math.min(current, remaining.length - 1)),
      });
    });
  }

  clear() {
    return this.replace([]);
  }

  private async navigate(action: Parameters<typeof navigate_music_queue>[1]["action"]) {
    const result = await navigate_music_queue(this.api, {
      revision: this.state.queue.revision,
      action,
    });
    this.publish({ queue: result.queue, loaded: true });
    if (result.itemId === undefined) throw new Error("Invalid queue navigation response");
    return result.itemId;
  }

  select(position: number) {
    return this.serialize(async () => {
      if (!Number.isInteger(position) || position < 0 || position >= this.state.queue.items.length)
        throw new Error("Choose a track in the queue.");
      return this.navigate({ type: "select", position });
    });
  }

  advance(direction: 1 | -1, ended = false) {
    return this.serialize(() => this.navigate({ type: "advance", direction, ended }));
  }

  setRepeat(mode: Repeat) {
    return this.serialize(() => this.navigate({ type: "repeat", mode }));
  }

  setShuffle(enabled: boolean) {
    return this.serialize(() => this.navigate({ type: "shuffle", enabled }));
  }
}
