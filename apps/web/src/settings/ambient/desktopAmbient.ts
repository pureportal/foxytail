import {
  ambientZoneMap,
  parseAmbientSettings,
  type AmbientReach,
  type AmbientRun,
  type AmbientSettings,
  type AmbientStats,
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

export const reachWled = (host: string) => invoke<AmbientReach>("ambient_reach", { host });

export const readAmbientStats = () => invoke<AmbientStats>("ambient_stats");

export function paintLeds(controllerId: string, runs: AmbientRun[]) {
  void invoke("ambient_paint", { controllerId, runs });
}
