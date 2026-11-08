import {
  defaultOfflineSettings,
  type OfflineChange,
  type OfflineEntry,
  type OfflineSettings,
  type OfflineStorage,
  type OfflineStore,
} from "@foxytail/features";
import type { OfflineDownload } from "@foxytail/contracts";
import Media from "../specs/NativeMedia";

const POLL_INTERVAL = 1000;

export const nativeOfflineStore: OfflineStore = {
  entries: async () =>
    (JSON.parse(await Media.offlineEntries()) as OfflineEntry[]).map((entry) => ({
      ...entry,
      artwork: entry.artwork ? `file://${entry.artwork}` : null,
    })),
  settings: async () => {
    const saved = await Media.offlineSettings();
    return {
      ...defaultOfflineSettings,
      ...(saved ? (JSON.parse(saved) as Partial<OfflineSettings>) : {}),
    };
  },
  updateSettings: (settings: OfflineSettings) =>
    Media.offlineUpdateSettings(JSON.stringify(settings)),
  storage: async () => JSON.parse(await Media.offlineStorage()) as OfflineStorage,
  save: (owner: string, download: OfflineDownload) =>
    Media.offlineSave(owner, JSON.stringify(download)),
  pause: (itemId: string) => Media.offlinePause(itemId),
  remove: (itemIds: string[]) => Media.offlineRemove(JSON.stringify(itemIds)),
  update: (itemId: string, change: OfflineChange) =>
    Media.offlineUpdate(itemId, JSON.stringify(change)),
  subscribe: (listener: () => void, failed: (error: unknown) => void) => {
    let revision = -1;
    let checking = false;
    const timer = setInterval(() => {
      if (checking) return;
      checking = true;
      void Media.offlineRevision()
        .then((next) => {
          if (next === revision) return;
          revision = next;
          listener();
        })
        .catch(failed)
        .finally(() => {
          checking = false;
        });
    }, POLL_INTERVAL);
    return () => clearInterval(timer);
  },
};

export async function nativeCapabilities() {
  return JSON.parse(await Media.capabilities());
}
