import { invoke } from "@tauri-apps/api/core";
import type { PlaybackSession } from "@foxytail/contracts";
export async function loadNativePlayer(origin: string, session: PlaybackSession) {
  await invoke("load_player", { origin, mediaUrl: session.media_url });
}
export async function controlNativePlayer(action: "play" | "pause" | "stop", position?: number) {
  await invoke("control_player", { action, position });
}
export async function saveDeviceCredential(serverId: string, origin: string, token: string) {
  await invoke("save_credential", { serverId, origin, token });
}
export async function readDeviceCredential(
  serverId: string,
  origin: string,
): Promise<string | null> {
  return invoke("read_credential", { serverId, origin });
}
