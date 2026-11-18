import {
  ambientZoneMap,
  parseAmbientSettings,
  type AmbientSettings,
  type WledDevice,
  type WledInfo,
} from "@foxytail/features";
import { invoke } from "../../native";

export async function readAmbientSettings() {
  return parseAmbientSettings((await invoke<string>("ambient_settings")) || null);
}

let saving: Promise<unknown> = Promise.resolve();

export function saveAmbientSettings(settings: AmbientSettings) {
  const saved = saving.then(() =>
    invoke<void>("ambient_configure", {
      settings: JSON.stringify(settings),
      zones: ambientZoneMap(settings),
    }),
  );
  saving = saved.catch(() => undefined);
  return saved;
}

export const discoverWled = () => invoke<WledDevice[]>("ambient_discover");

export const inspectWled = (host: string) => invoke<WledInfo>("ambient_inspect", { host });

export function highlightLeds(controllerId: string, start: number, count: number) {
  void invoke("ambient_highlight", { controllerId, start, count });
}
