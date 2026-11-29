import { useEffect, useMemo } from "react";
import { AppState, Platform } from "react-native";
import type { Api } from "@foxytail/sdk";
import {
  DeviceSettingsSync,
  deviceAmbient,
  devicePlayback,
  localAmbient,
  localPlayback,
  type DeviceSettingsStore,
  type OfflineLibrary,
} from "@foxytail/features";
import Media from "./specs/NativeMedia";
import { refreshAppUpdates } from "./AppUpdates";
import { nativeOfflineStore } from "./offline/nativeStore";
import {
  readPlaybackPreferences,
  savePlaybackPreferences,
  type PlaybackPreferences,
} from "./playbackPreferences";
import { readAmbientSettings, saveAmbientSettings } from "./settings/ambient/ambientBridge";

const SYNC_INTERVAL = 30_000;

function androidStore(offline: OfflineLibrary): DeviceSettingsStore {
  return {
    platform: Platform.isTV ? "android_tv" : "android",
    read: async () => {
      const updates = JSON.parse(await Media.appUpdateState()) as { automatic: boolean };
      return {
        playback: devicePlayback(await readPlaybackPreferences()),
        offline: await nativeOfflineStore.settings(),
        ...(Platform.isTV ? { ambient: deviceAmbient(await readAmbientSettings()) } : {}),
        updates: { automatic: updates.automatic },
      };
    },
    apply: async (settings) => {
      if (settings.playback)
        await savePlaybackPreferences(localPlayback(settings.playback) as PlaybackPreferences);
      if (settings.offline) await offline.updateSettings(settings.offline);
      if (settings.ambient && Platform.isTV)
        await saveAmbientSettings(localAmbient(settings.ambient));
      if (settings.updates) {
        await Media.setAutomaticAppUpdates(settings.updates.automatic);
        await refreshAppUpdates();
      }
    },
  };
}

export function useDeviceSettingsSync(
  api: Api | null,
  session: string | null,
  offline: OfflineLibrary,
  report: (error: unknown) => void,
) {
  const sync = useMemo(
    () => (api && session ? new DeviceSettingsSync(api, androidStore(offline)) : null),
    [api, session, offline],
  );
  useEffect(() => {
    if (!sync) return;
    const tick = () => {
      if (AppState.currentState === "active") sync.sync().catch(report);
    };
    tick();
    const timer = setInterval(tick, SYNC_INTERVAL);
    const foreground = AppState.addEventListener("change", (state) => {
      if (state === "active") tick();
    });
    return () => {
      clearInterval(timer);
      foreground.remove();
    };
  }, [sync, report]);
  return sync;
}
