import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Api } from "@foxytail/sdk";
import {
  DeviceSettingsSync,
  deviceAmbient,
  deviceOffline,
  devicePlayback,
  localAmbient,
  localOffline,
  localPlayback,
  type DeviceSettingsStore,
  type OfflineLibrary,
} from "@foxytail/features";
import { desktopOfflineStore } from "./offline/desktopStore";
import { readAmbientSettings, saveAmbientSettings } from "./settings/ambient/desktopAmbient";
import {
  parsePlayerPreferences,
  readPlayerPreferences,
  savePlayerPreferences,
} from "./playerPreferences";

const SYNC_INTERVAL = 30_000;

function windowsStore(offline: OfflineLibrary): DeviceSettingsStore {
  return {
    platform: "windows",
    read: async () => ({
      playback: devicePlayback(readPlayerPreferences()),
      offline: deviceOffline(await desktopOfflineStore.settings()),
      ambient: deviceAmbient(await readAmbientSettings()),
    }),
    apply: async (settings) => {
      if (settings.playback)
        savePlayerPreferences(
          parsePlayerPreferences({
            ...readPlayerPreferences(),
            ...localPlayback(settings.playback),
          }),
        );
      if (settings.offline) await offline.updateSettings(localOffline(settings.offline));
      if (settings.ambient) await saveAmbientSettings(localAmbient(settings.ambient));
    },
  };
}

export function useDeviceSettingsSync(
  api: Api,
  session: string | null,
  offline: OfflineLibrary | null,
  report: (error: unknown) => void,
) {
  const sync = useMemo(
    () => (session && offline ? new DeviceSettingsSync(api, windowsStore(offline)) : null),
    [api, session, offline],
  );
  useEffect(() => {
    if (!sync) return;
    const tick = () => void sync.sync().catch(report);
    tick();
    const timer = window.setInterval(tick, SYNC_INTERVAL);
    window.addEventListener("focus", tick);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", tick);
    };
  }, [sync, report]);
  return sync;
}

const DeviceSettingsContext = createContext<DeviceSettingsSync | null>(null);

export function DeviceSettingsProvider({
  value,
  children,
}: {
  value: DeviceSettingsSync | null;
  children: ReactNode;
}) {
  return <DeviceSettingsContext value={value}>{children}</DeviceSettingsContext>;
}

export function useDeviceSettings() {
  return useContext(DeviceSettingsContext);
}

export function useDeviceSettingsState(sync: DeviceSettingsSync | null) {
  const subscribe = useCallback(
    (listener: () => void) => sync?.subscribe(listener) ?? (() => undefined),
    [sync],
  );
  return useSyncExternalStore(subscribe, () => sync?.current ?? null);
}
