import { convertFileSrc } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  defaultOfflineSettings,
  type OfflineChange,
  type OfflineEntry,
  type OfflineSettings,
  type OfflineStorage,
  type OfflineStore,
} from "@foxytail/features";
import type { OfflineDownload } from "@foxytail/contracts";
import { invoke } from "../native";

export type OfflineSource = {
  media: string;
  kind: "file" | "hls";
  subtitles: { path: string; label: string; language: string | null; forced: boolean }[];
  artwork: string | null;
};

export const desktopOfflineStore: OfflineStore = {
  entries: async () =>
    (await invoke<OfflineEntry[]>("offline_entries")).map((entry) => ({
      ...entry,
      artwork: entry.artwork ? convertFileSrc(entry.artwork) : null,
    })),
  settings: async () => ({
    ...defaultOfflineSettings,
    ...(await invoke<Partial<OfflineSettings> | null>("offline_settings")),
  }),
  updateSettings: (settings: OfflineSettings) => invoke("offline_update_settings", { settings }),
  storage: () => invoke<OfflineStorage>("offline_storage"),
  save: (owner: string, download: OfflineDownload) => invoke("offline_save", { owner, download }),
  pause: (itemId: string) => invoke("offline_pause", { itemId }),
  remove: (itemIds: string[]) => invoke("offline_remove", { itemIds }),
  update: (itemId: string, change: OfflineChange) => invoke("offline_update", { itemId, change }),
  subscribe: (listener: () => void, failed: (error: unknown) => void) => {
    let stop: (() => void) | null = null;
    let disposed = false;
    void listen("offline://changed", listener).then((unlisten) => {
      if (disposed) unlisten();
      else stop = unlisten;
    }, failed);
    return () => {
      disposed = true;
      stop?.();
    };
  },
};

export async function offlineSource(itemId: string): Promise<OfflineSource> {
  const source = await invoke<OfflineSource>("offline_source", { itemId });
  return {
    ...source,
    media: convertFileSrc(source.media),
    subtitles: source.subtitles.map((subtitle) => ({
      ...subtitle,
      path: convertFileSrc(subtitle.path),
    })),
    artwork: source.artwork ? convertFileSrc(source.artwork) : null,
  };
}
