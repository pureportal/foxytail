import {
  createContext,
  useCallback,
  useContext,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { DeviceSettingsSync } from "@foxytail/features";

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
