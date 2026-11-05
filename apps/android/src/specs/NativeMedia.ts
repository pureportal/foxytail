import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";
export interface Spec extends TurboModule {
  appUpdateState(): Promise<string>;
  checkAppUpdate(automatic: boolean): Promise<void>;
  installAppUpdate(): Promise<void>;
  setAutomaticAppUpdates(enabled: boolean): Promise<void>;
  readTheme(): Promise<string | null>;
  writeTheme(theme: string): Promise<void>;
  request(url: string, options: string): Promise<string>;
  selectNzb(): Promise<string | null>;
  canScanServerCode(): Promise<boolean>;
  scanServerCode(): Promise<string | null>;
  discoverServers(): Promise<string>;
  cancelServerDiscovery(): Promise<void>;
  connectionQrCode(value: string): Promise<string>;
  startVideo(
    origin: string,
    profileId: string,
    sessionId: string,
    permissionsVersion: string,
    itemId: string,
  ): Promise<void>;
  startMovie(
    origin: string,
    profileId: string,
    sessionId: string,
    permissionsVersion: string,
    movieId: string,
    editionId: string | null,
    fileId: string | null,
    fingerprint: string | null,
    resume: boolean,
    startAt: number | null,
  ): Promise<void>;
  startVideoQueue(
    origin: string,
    profileId: string,
    sessionId: string,
    permissionsVersion: string,
    seriesId: string | null,
  ): Promise<void>;
  videoSnapshot(): Promise<string>;
  showVideo(playbackId: string): Promise<void>;
  stopPlayback(playbackId: string): Promise<void>;
  startMusicQueue(
    origin: string,
    profileId: string,
    sessionId: string,
    permissionsVersion: string,
    resume: boolean,
  ): Promise<void>;
  musicSnapshot(): Promise<string>;
  musicPlaybackSnapshot(): Promise<string>;
  setMusicSleepTimer(playbackId: string, minutes: number): Promise<void>;
  syncMusicQueue(): Promise<void>;
  stop(): Promise<void>;
  playbackForeground(): Promise<boolean>;
  setProtectedScope(enabled: boolean, remainingMillis: number, lease: string): Promise<void>;
  capabilities(): Promise<string>;
  prepareCredential(serverId: string, origin: string, token: string): Promise<string>;
  disconnect(): Promise<void>;
  saveCredential(serverId: string, origin: string, token: string): Promise<void>;
  readCredential(serverId: string, origin: string): Promise<string | null>;
  forgetCredential(serverId: string): Promise<void>;
  listServers(): Promise<string>;
  rememberServer(serverId: string, origin: string, name: string): Promise<void>;
  renameServer(serverId: string, origin: string, name: string): Promise<void>;
  forgetServer(serverId: string): Promise<void>;
  resetServers(): Promise<void>;
}
export default TurboModuleRegistry.getEnforcing<Spec>("FoxytailMedia");
