import type {
  Capabilities,
  OfflineDownload,
  OfflineMetadata,
  OfflineProgress,
} from "@foxytail/contracts";
import {
  type Api,
  complete_offline_download,
  create_offline_download,
  delete_offline_download,
  sync_offline_downloads,
  get_next_episode,
} from "@foxytail/sdk";
import { message } from "./api-errors.ts";

export type OfflineQuality = "original" | "1080p" | "720p";

export type OfflineSettings = {
  quality: OfflineQuality;
  wifi_only: boolean;
  smart_downloads: boolean;
};

export const defaultOfflineSettings: OfflineSettings = {
  quality: "original",
  wifi_only: true,
  smart_downloads: true,
};

export const offlineQualityLabels: Record<OfflineQuality, string> = {
  original: "Original",
  "1080p": "1080p",
  "720p": "720p",
};

export type OfflineEntryState =
  | "preparing"
  | "waiting"
  | "downloading"
  | "paused"
  | "ready"
  | "failed";

export type OfflineEntry = {
  item_id: string;
  download_id: string;
  owner: string;
  file_id: string;
  source_fingerprint: string;
  delivery: "original" | "converted";
  state: OfflineEntryState;
  received: number;
  size: number | null;
  preparation: number | null;
  error: string | null;
  outdated: boolean;
  reported: boolean;
  added_at: string;
  metadata: OfflineMetadata;
  progress: OfflineProgress | null;
  artwork: string | null;
};

export type OfflineStorage = { used: number; free: number | null };

export type OfflineChange = Partial<
  Pick<OfflineEntry, "outdated" | "reported" | "progress" | "state" | "error" | "preparation">
>;

export interface OfflineStore {
  entries(): Promise<OfflineEntry[]>;
  settings(): Promise<OfflineSettings>;
  updateSettings(settings: OfflineSettings): Promise<void>;
  storage(): Promise<OfflineStorage>;
  save(owner: string, download: OfflineDownload): Promise<void>;
  pause(itemId: string): Promise<void>;
  remove(itemIds: string[]): Promise<void>;
  update(itemId: string, change: OfflineChange): Promise<void>;
  subscribe(listener: () => void, failed: (error: unknown) => void): () => void;
}

export type OfflineSnapshot = {
  entries: OfflineEntry[];
  settings: OfflineSettings;
  storage: OfflineStorage;
  loaded: boolean;
  error: string;
};

const qualityLimits: Record<OfflineQuality, Partial<Capabilities>> = {
  original: {},
  "1080p": { maxWidth: 1920, maxHeight: 1080, maxBitrate: 10_000_000 },
  "720p": { maxWidth: 1280, maxHeight: 720, maxBitrate: 4_000_000 },
};

const unfinished: OfflineEntryState[] = ["preparing", "waiting", "failed"];

export function offlineOwner(serverId: string, accountId: string) {
  return `${serverId}:${accountId}`;
}

export class OfflineLibrary {
  private state: OfflineSnapshot = {
    entries: [],
    settings: defaultOfflineSettings,
    storage: { used: 0, free: null },
    loaded: false,
    error: "",
  };
  private listeners = new Set<() => void>();
  private pending = new Set<string>();
  private readonly store: OfflineStore;
  private readonly capabilities: () => Promise<Capabilities>;

  constructor(store: OfflineStore, capabilities: () => Promise<Capabilities>) {
    this.store = store;
    this.capabilities = capabilities;
  }

  getSnapshot = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  watch() {
    const failed = (error: unknown) => {
      this.state = { ...this.state, loaded: true, error: message(error) };
      this.listeners.forEach((listener) => listener());
    };
    const refresh = () => void this.reload().catch(failed);
    refresh();
    return this.store.subscribe(refresh, failed);
  }

  async reload() {
    const [entries, settings, storage] = await Promise.all([
      this.store.entries(),
      this.store.settings(),
      this.store.storage(),
    ]);
    this.state = { entries, settings, storage, loaded: true, error: "" };
    this.listeners.forEach((listener) => listener());
  }

  owned(owner: string) {
    return this.state.entries.filter((entry) => entry.owner === owner);
  }

  entry(owner: string, itemId: string) {
    return this.state.entries.find((entry) => entry.owner === owner && entry.item_id === itemId);
  }

  async updateSettings(settings: OfflineSettings) {
    await this.store.updateSettings(settings);
    await this.reload();
  }

  private async request(api: Api, itemId: string, fileId?: string) {
    const capabilities = await this.capabilities();
    return create_offline_download(api, {
      itemId: itemId,
      fileId: fileId ?? null,
      capabilities: { ...capabilities, ...qualityLimits[this.state.settings.quality] },
    });
  }

  async add(api: Api, owner: string, itemIds: string[], fileId?: string) {
    const failures: string[] = [];
    for (const itemId of itemIds) {
      if (this.pending.has(itemId) || this.entry(owner, itemId)) continue;
      this.pending.add(itemId);
      try {
        await this.store.save(owner, await this.request(api, itemId, fileId));
      } catch (error) {
        failures.push(message(error));
      } finally {
        this.pending.delete(itemId);
      }
    }
    await this.reload();
    if (failures.length) throw new Error(failures[0]);
  }

  async resume(api: Api, owner: string) {
    for (const entry of this.owned(owner)) {
      if (!unfinished.includes(entry.state) && !entry.outdated) continue;
      if (entry.state === "failed" && !entry.outdated && entry.error === "storage_full") continue;
      try {
        await this.store.save(owner, await this.request(api, entry.item_id, entry.file_id));
      } catch (error) {
        await this.store.update(entry.item_id, { state: "failed", error: message(error) });
      }
    }
    await this.reload();
  }

  async retry(api: Api, owner: string, itemId: string) {
    const entry = this.entry(owner, itemId);
    if (!entry) return;
    await this.store.save(owner, await this.request(api, itemId, entry.file_id));
    await this.reload();
  }

  async pause(itemId: string) {
    await this.store.pause(itemId);
    await this.reload();
  }

  async remove(api: Api | null, owner: string, itemIds: string[]) {
    const entries = this.owned(owner).filter((entry) => itemIds.includes(entry.item_id));
    await this.store.remove(entries.map((entry) => entry.item_id));
    if (api)
      await Promise.allSettled(
        entries.map((entry) => delete_offline_download(api, { id: entry.download_id })),
      );
    await this.reload();
  }

  async saveProgress(itemId: string, position: number, duration: number) {
    const watched = duration > 0 && position >= duration * 0.92;
    await this.store.update(itemId, {
      progress: {
        itemId: itemId,
        position: watched ? 0 : position,
        duration,
        watched,
        updatedAt: new Date().toISOString(),
      },
    });
    await this.reload();
  }

  async sync(api: Api, owner: string) {
    const entries = this.owned(owner);
    if (!entries.length) return;
    for (const entry of entries.filter((entry) => entry.state === "ready" && !entry.reported)) {
      await complete_offline_download(api, { id: entry.download_id }).catch(() => undefined);
      await this.store.update(entry.item_id, { reported: true });
    }
    const result = await sync_offline_downloads(api, {
      copies: entries.map((entry) => ({
        itemId: entry.item_id,
        fileId: entry.file_id,
        sourceFingerprint: entry.source_fingerprint,
      })),
      progress: entries.flatMap((entry) => (entry.progress ? [entry.progress] : [])),
    });
    const revoked = result.copies
      .filter((copy) => copy.status === "revoked")
      .map((copy) => copy.itemId);
    if (revoked.length) await this.store.remove(revoked);
    for (const copy of result.copies) {
      const entry = entries.find((candidate) => candidate.item_id === copy.itemId);
      if (entry && copy.status !== "revoked" && entry.outdated !== (copy.status === "changed"))
        await this.store.update(copy.itemId, { outdated: copy.status === "changed" });
    }
    for (const progress of result.progress) {
      const entry = entries.find((candidate) => candidate.item_id === progress.itemId);
      if (
        entry &&
        (!entry.progress || Date.parse(entry.progress.updatedAt) < Date.parse(progress.updatedAt))
      )
        await this.store.update(entry.item_id, { progress });
    }
    await this.reload();
    if (this.state.settings.smart_downloads) await this.replaceWatched(api, owner);
  }

  keepInSync(api: Api, owner: string, report: (error: unknown) => void) {
    let stopped = false;
    let running = false;
    const run = async (full: boolean) => {
      if (running || stopped) return;
      running = true;
      try {
        if (full) await this.sync(api, owner);
        await this.resume(api, owner);
        if (!stopped) report(null);
      } catch (error) {
        if (!stopped) report(error);
      } finally {
        running = false;
      }
    };
    void run(true);
    const preparing = setInterval(() => {
      if (this.owned(owner).some((entry) => entry.state === "preparing")) void run(false);
    }, 5000);
    const periodic = setInterval(() => void run(true), 10 * 60_000);
    return () => {
      stopped = true;
      clearInterval(preparing);
      clearInterval(periodic);
    };
  }

  private async replaceWatched(api: Api, owner: string) {
    const watched = this.owned(owner).filter(
      (entry) => entry.state === "ready" && entry.metadata.series && entry.progress?.watched,
    );
    const handled = new Set<string>();
    for (const entry of watched) {
      const series = entry.metadata.series!.id;
      if (handled.has(series)) continue;
      handled.add(series);
      const next = await get_next_episode(api, { id: series }).catch(() => null);
      if (!next?.itemId || this.entry(owner, next.itemId)) continue;
      await this.add(api, owner, [next.itemId]);
      await this.remove(
        api,
        owner,
        watched
          .filter((candidate) => candidate.metadata.series?.id === series)
          .map((candidate) => candidate.item_id),
      );
    }
  }
}

export type OfflineGroup = {
  key: string;
  kind: "movie" | "series" | "music" | "video";
  title: string;
  entries: OfflineEntry[];
  size: number;
};

function groupKey(entry: OfflineEntry): Pick<OfflineGroup, "key" | "kind" | "title"> {
  const { metadata } = entry;
  if (metadata.series)
    return { key: `series:${metadata.series.id}`, kind: "series", title: metadata.series.title };
  if (metadata.release)
    return { key: `release:${metadata.release.id}`, kind: "music", title: metadata.release.title };
  if (metadata.kind === "music")
    return { key: `track:${entry.item_id}`, kind: "music", title: metadata.title };
  if (metadata.movieId)
    return { key: `movie:${entry.item_id}`, kind: "movie", title: metadata.title };
  return { key: `video:${entry.item_id}`, kind: "video", title: metadata.title };
}

function entryOrder(left: OfflineEntry, right: OfflineEntry) {
  const a = left.metadata;
  const b = right.metadata;
  return (
    (a.season ?? 0) - (b.season ?? 0) ||
    (a.episode ?? 0) - (b.episode ?? 0) ||
    (a.disc ?? 0) - (b.disc ?? 0) ||
    (a.track ?? 0) - (b.track ?? 0) ||
    a.title.localeCompare(b.title)
  );
}

export function offlineGroups(entries: OfflineEntry[]): OfflineGroup[] {
  const groups = new Map<string, OfflineGroup>();
  for (const entry of entries) {
    const { key, kind, title } = groupKey(entry);
    const group = groups.get(key) ?? { key, kind, title, entries: [], size: 0 };
    group.entries.push(entry);
    group.size += entry.size ?? entry.received;
    groups.set(key, group);
  }
  return [...groups.values()]
    .map((group) => ({ ...group, entries: group.entries.sort(entryOrder) }))
    .sort((left, right) => left.title.localeCompare(right.title));
}

export function offlineEntryLabel(entry: OfflineEntry) {
  const { metadata } = entry;
  if (metadata.series && metadata.episode != null)
    return `${metadata.season ? `S${metadata.season} · ` : ""}E${metadata.episode} · ${metadata.title}`;
  if (metadata.release && metadata.track != null) return `${metadata.track}. ${metadata.title}`;
  return metadata.title;
}

export function offlineEntryDetail(entry: OfflineEntry) {
  const { metadata } = entry;
  if (metadata.series) return metadata.series.title;
  if (metadata.kind === "music") return metadata.artist ?? metadata.release?.title ?? null;
  return metadata.year ? String(metadata.year) : null;
}

export function offlineTransfer(entry: OfflineEntry) {
  if (entry.state === "preparing") return entry.preparation ?? 0;
  if (entry.state === "ready") return 1;
  return entry.size ? Math.min(1, entry.received / entry.size) : 0;
}

export type OfflineStatus = "none" | "active" | "paused" | "failed" | "ready";

const transferring: OfflineEntryState[] = ["preparing", "waiting", "downloading"];

export function offlineStatus(entries: OfflineEntry[], items: string[]) {
  const selected = entries.filter((entry) => items.includes(entry.item_id));
  const missing = items.filter((item) => !selected.some((entry) => entry.item_id === item));
  const ready = selected.filter((entry) => entry.state === "ready").length;
  const fraction =
    items.length > 0
      ? selected.reduce((sum, entry) => sum + offlineTransfer(entry), 0) / items.length
      : 0;
  const status: OfflineStatus =
    items.length > 0 && ready === items.length
      ? "ready"
      : selected.some((entry) => transferring.includes(entry.state))
        ? "active"
        : selected.some((entry) => entry.state === "failed")
          ? "failed"
          : selected.some((entry) => entry.state === "paused")
            ? "paused"
            : "none";
  return { status, fraction, missing };
}

export function offlineStatusLabel(status: OfflineStatus, fraction: number, action: string) {
  if (status === "ready") return "Downloaded";
  if (status === "active") return `Downloading ${Math.round(fraction * 100)}%`;
  if (status === "paused") return "Paused";
  if (status === "failed") return "Download failed";
  return action;
}

export const offlineStateLabels: Record<OfflineEntryState, string> = {
  preparing: "Preparing",
  waiting: "Waiting",
  downloading: "Downloading",
  paused: "Paused",
  ready: "Downloaded",
  failed: "Failed",
};

const offlineErrors: Record<string, string> = {
  storage_full: "Not enough space on this device.",
  wifi_required: "Waiting for Wi-Fi.",
  network_unavailable: "Waiting for a connection.",
  transfer_failed: "The download stopped. Try again.",
  source_changed: "The file changed on the server.",
};

export function offlineError(code: string | null) {
  if (!code) return null;
  return offlineErrors[code] ?? code;
}
