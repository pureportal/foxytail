import {
  ambientZoneMap,
  parseAmbientSettings,
  parseWledDevices,
  parseWledInfo,
  type AmbientSettings,
} from "@foxytail/features";
import Ambient from "../../specs/NativeAmbient";

export async function readAmbientSettings() {
  return parseAmbientSettings((await Ambient.settings()) || null);
}

export function saveAmbientSettings(settings: AmbientSettings) {
  return Ambient.configure(JSON.stringify(settings), JSON.stringify(ambientZoneMap(settings)));
}

export async function discoverWled() {
  return parseWledDevices(await Ambient.discover());
}

export async function inspectWled(host: string) {
  return parseWledInfo(await Ambient.inspect(host));
}

export function highlightLeds(controllerId: string, start: number, count: number) {
  void Ambient.highlight(controllerId, start, count);
}

export const screenCapturing = () => Ambient.capturing();
export const requestScreenCapture = () => Ambient.requestScreenCapture();
