import type { Identity, Notification, NotificationChoices } from "@foxytail/contracts";
import { list_notifications, mark_notifications_read, type Api } from "@foxytail/sdk";
import type { TitleTarget } from "./catalog.ts";

const notificationChoiceLabels: Record<keyof NotificationChoices, string> = {
  ready: "Ready to watch",
  newEpisode: "New episodes",
  approval: "Requests that need approval",
};

export function notificationChoicesFor({ admin, child }: Pick<Identity, "admin" | "child">) {
  const choices: (keyof NotificationChoices)[] = [
    "newEpisode",
    ...(child ? [] : (["ready"] as const)),
    ...(admin ? (["approval"] as const) : []),
  ];
  return choices.map((choice) => [choice, notificationChoiceLabels[choice]] as const);
}

const inboxSize = 50;
const refreshMillis = 60_000;

export type NotificationTarget = Pick<Notification, "kind" | "movieId" | "seriesId">;

export function notificationTitle({
  movieId,
  seriesId,
}: Omit<NotificationTarget, "kind">): TitleTarget | null {
  if (movieId) return { type: "movie", id: movieId };
  return seriesId ? { type: "series", id: seriesId } : null;
}

export class NotificationInbox {
  private entries: Notification[] | null = null;
  private listeners = new Set<() => void>();
  private timer: ReturnType<typeof setInterval> | undefined;
  private generation = 0;
  private api: Api;

  constructor(api: Api) {
    this.api = api;
  }

  getSnapshot = () => this.entries;

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      const check = () => void this.refresh().catch(() => undefined);
      this.timer = setInterval(check, refreshMillis);
      check();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) clearInterval(this.timer);
    };
  };

  async refresh() {
    const requested = ++this.generation;
    const { items } = await list_notifications(this.api, { limit: inboxSize });
    if (requested === this.generation) this.show(items);
  }

  async open(): Promise<ReadonlySet<string>> {
    await this.refresh();
    const entries = this.entries ?? [];
    const unread = new Set(entries.filter((entry) => !entry.read).map((entry) => entry.id));
    if (unread.size > 0) {
      await mark_notifications_read(this.api);
      this.generation++;
      this.show(entries.map((entry) => ({ ...entry, read: true })));
    }
    return unread;
  }

  private show(entries: Notification[]) {
    this.entries = entries;
    for (const listener of this.listeners) listener();
  }
}

export function unreadNotifications(entries: readonly Notification[] | null) {
  return entries?.filter((entry) => !entry.read).length ?? 0;
}
