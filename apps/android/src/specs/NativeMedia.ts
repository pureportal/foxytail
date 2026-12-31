import type { TurboModule } from "react-native";
import { TurboModuleRegistry } from "react-native";
export interface Spec extends TurboModule {
  appUpdateState(): Promise<string>;
  checkAppUpdate(origin: string, automatic: boolean): Promise<void>;
  installAppUpdate(): Promise<void>;
  setAutomaticAppUpdates(enabled: boolean): Promise<void>;
  readTheme(): Promise<string | null>;
  writeTheme(theme: string): Promise<void>;
  playbackPreferences(): Promise<string>;
  savePlaybackPreferences(preferences: string): Promise<void>;
  readerPreferences(): Promise<string | null>;
  saveReaderPreferences(preferences: string): Promise<void>;
  browsingSorts(): Promise<string | null>;
  saveBrowsingSorts(sorts: string): Promise<void>;
  advancedSettings(): Promise<boolean>;
  saveAdvancedSettings(enabled: boolean): Promise<void>;
  isHomeApp(): Promise<boolean>;
  launcherApps(): Promise<string>;
  launchApp(packageName: string): Promise<void>;
  openSystemSettings(): Promise<void>;
  requestHomeRole(): Promise<void>;
  pinnedApps(): Promise<string | null>;
  savePinnedApps(packages: string): Promise<void>;
  request(url: string, options: string): Promise<string>;
  bookResource(url: string, version: string): Promise<string>;
  pdfPage(path: string, page: number, width: number): Promise<string>;
  artwork(
    kind: string,
    id: string,
    backdrop: boolean,
    fingerprint: string,
    profile: string,
    permissions: string,
    unlocked: boolean,
  ): Promise<string>;
  discoverImage(
    size: string,
    file: string,
    profile: string,
    permissions: string,
    unlocked: boolean,
  ): Promise<string>;
  selectNzb(): Promise<string | null>;
  canPickDocuments(): Promise<boolean>;
  pickTextDocument(): Promise<string | null>;
  pickImage(): Promise<string | null>;
  pickUploadFiles(kind: string): Promise<string | null>;
  copyText(text: string): Promise<void>;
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
    startAt: number | null,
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
    startEpisodeId: string | null,
    order: string | null,
    orderId: string | null,
    shuffle: boolean,
    startAt: number | null,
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
  controlMusic(playbackId: string, command: string): Promise<void>;
  syncMusicQueue(): Promise<void>;
  stop(): Promise<void>;
  playbackForeground(): Promise<boolean>;
  longPressFeedback(): void;
  closeKeyboard(input: number): void;
  playerState(): Promise<string>;
  controlPlayer(command: string): Promise<void>;
  delay(millis: number): Promise<void>;
  setProtectedScope(enabled: boolean, remainingMillis: number, lease: string): Promise<void>;
  capabilities(): Promise<string>;
  authorizationSecrets(): Promise<string>;
  prepareCredential(serverId: string, origin: string, token: string): Promise<string>;
  disconnect(): Promise<void>;
  saveCredential(serverId: string, origin: string, token: string, name: string): Promise<void>;
  listCredentials(serverId: string, origin: string): Promise<string>;
  labelCredential(serverId: string, origin: string, sessionId: string, name: string): Promise<void>;
  readCredential(
    serverId: string,
    origin: string,
    sessionId: string | null,
  ): Promise<string | null>;
  forgetCredential(serverId: string, sessionId: string): Promise<void>;
  listServers(): Promise<string>;
  rememberServer(serverId: string, origin: string, name: string): Promise<void>;
  renameServer(serverId: string, origin: string, name: string): Promise<void>;
  forgetServer(serverId: string): Promise<void>;
  resetServers(): Promise<void>;
  offlineEntries(): Promise<string>;
  offlineSettings(): Promise<string | null>;
  offlineUpdateSettings(settings: string): Promise<void>;
  offlineStorage(): Promise<string>;
  offlineSave(owner: string, download: string): Promise<void>;
  offlinePause(itemId: string): Promise<void>;
  offlineRemove(itemIds: string): Promise<void>;
  offlineUpdate(itemId: string, change: string): Promise<void>;
  offlineRevision(): Promise<number>;
  offlinePlay(itemIds: string, index: number): Promise<void>;
  offlineOwner(): Promise<string | null>;
  setOfflineOwner(owner: string): Promise<void>;
}
export default TurboModuleRegistry.getEnforcing<Spec>("FoxytailMedia");
