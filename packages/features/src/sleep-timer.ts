export const sleepMinutes = [1, 5, 15, 30, 60, 90, 120, 180] as const;

export function sleepTime(remaining: number): string {
  const seconds = Math.ceil(Math.max(0, remaining) / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

type Snapshot = { minutes: number; remaining_ms: number };

export class SleepTimer {
  private state: Snapshot = { minutes: 0, remaining_ms: 0 };
  private deadline: number | null = null;
  private pendingPause = false;
  private didExpire = false;
  private pause: (() => boolean) | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private readonly now: () => number;

  constructor(now: () => number) {
    this.now = now;
  }

  getSnapshot = () => this.state;
  get expired() {
    return this.didExpire;
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  private publish(state: Snapshot) {
    this.state = state;
    this.listeners.forEach((listener) => listener());
  }

  setMinutes(minutes: number) {
    if (!Number.isInteger(minutes) || minutes < 0 || minutes > 180)
      throw new Error("Choose a sleep timer between 1 and 180 minutes.");
    this.clear();
    if (minutes === 0) return;
    this.deadline = this.now() + minutes * 60000;
    this.publish({ minutes, remaining_ms: minutes * 60000 });
    this.check();
  }

  bind(pause: () => boolean) {
    this.pause = pause;
    this.check();
    return () => {
      if (this.pause === pause) this.pause = null;
    };
  }

  private consume() {
    if (!this.pendingPause || !this.pause) return;
    this.pendingPause = false;
    if (!this.pause()) this.pendingPause = true;
  }

  check = () => {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    if (this.deadline === null) {
      this.consume();
      return;
    }
    const remaining = Math.max(0, this.deadline - this.now());
    if (remaining === 0) {
      this.deadline = null;
      this.pendingPause = true;
      this.didExpire = true;
      this.publish({ minutes: 0, remaining_ms: 0 });
      this.consume();
      return;
    }
    this.publish({ minutes: this.state.minutes, remaining_ms: remaining });
    this.timer = setTimeout(this.check, Math.min(remaining, 1000));
  };

  clear() {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
    this.deadline = null;
    this.pendingPause = false;
    this.didExpire = false;
    this.publish({ minutes: 0, remaining_ms: 0 });
  }

  resume() {
    this.pendingPause = false;
    this.didExpire = false;
  }
}
