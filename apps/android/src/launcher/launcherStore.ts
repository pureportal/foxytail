import { useSyncExternalStore } from "react";
import { AppState, Platform, ToastAndroid } from "react-native";
import Media from "../specs/NativeMedia";

export type LauncherApp = {
  package: string;
  label: string;
  icon: string | null;
  banner: string | null;
};

type LauncherSnapshot = {
  loaded: boolean;
  home: boolean;
  apps: readonly LauncherApp[];
  pinned: readonly string[];
};

function report(error: unknown) {
  ToastAndroid.show(error instanceof Error ? error.message : String(error), ToastAndroid.SHORT);
}

function parsePinned(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : [];
  } catch {
    return [];
  }
}

class LauncherStore {
  private snapshot: LauncherSnapshot = { loaded: false, home: false, apps: [], pinned: [] };
  private listeners = new Set<() => void>();
  private stopWatching: (() => void) | null = null;
  private refreshing: Promise<void> | null = null;
  private savedPinned: Promise<string[]> | null = null;
  private listedApps = "";

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    if (!this.stopWatching) {
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") void this.refresh();
      });
      this.stopWatching = () => subscription.remove();
      void this.refresh();
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) {
        this.stopWatching?.();
        this.stopWatching = null;
      }
    };
  };

  getSnapshot = () => this.snapshot;

  refresh() {
    this.savedPinned ??= Media.pinnedApps().then(parsePinned, (error: unknown) => {
      report(error);
      return [];
    });
    this.refreshing ??= Promise.all([Media.isHomeApp(), Media.launcherApps()])
      .then(async ([home, apps]) => {
        const pinned = await this.savedPinned!;
        const unchanged =
          this.snapshot.loaded &&
          home === this.snapshot.home &&
          apps === this.listedApps &&
          pinned === this.snapshot.pinned;
        if (unchanged) return;
        this.listedApps = apps;
        this.update({ loaded: true, home, apps: JSON.parse(apps) as LauncherApp[], pinned });
      })
      .catch((error: unknown) => {
        this.update({ ...this.snapshot, loaded: true });
        report(error);
      })
      .finally(() => {
        this.refreshing = null;
      });
    return this.refreshing;
  }

  togglePinned(packageName: string) {
    this.savePinned(
      this.snapshot.pinned.includes(packageName)
        ? this.snapshot.pinned.filter((entry) => entry !== packageName)
        : [...this.snapshot.pinned, packageName],
    );
  }

  movePinned(packageName: string, position: number) {
    const installed = new Set(this.snapshot.apps.map((app) => app.package));
    const pinned = this.snapshot.pinned.filter(
      (entry) => entry !== packageName && installed.has(entry),
    );
    pinned.splice(position, 0, packageName);
    this.savePinned(pinned);
  }

  private savePinned(pinned: string[]) {
    this.update({ ...this.snapshot, pinned });
    this.savedPinned = Promise.resolve(pinned);
    Media.savePinnedApps(JSON.stringify(pinned)).catch(report);
  }

  private update(snapshot: LauncherSnapshot) {
    this.snapshot = snapshot;
    this.listeners.forEach((listener) => listener());
  }
}

const store = new LauncherStore();
const unavailable: LauncherSnapshot = { loaded: true, home: false, apps: [], pinned: [] };
const subscribeNowhere = () => () => {};
const readUnavailable = () => unavailable;

export function useLauncher() {
  const snapshot = useSyncExternalStore(
    Platform.isTV ? store.subscribe : subscribeNowhere,
    Platform.isTV ? store.getSnapshot : readUnavailable,
  );
  const pinnedApps = snapshot.pinned.flatMap((packageName) =>
    snapshot.apps.filter((app) => app.package === packageName),
  );
  return {
    loaded: snapshot.loaded,
    home: snapshot.home,
    apps: snapshot.apps,
    pinnedApps,
    pinnedPosition: (packageName: string) =>
      pinnedApps.findIndex((app) => app.package === packageName),
    togglePinned: (packageName: string) => store.togglePinned(packageName),
    movePinned: (packageName: string, position: number) => store.movePinned(packageName, position),
  };
}

export function requestHomeRole() {
  Media.requestHomeRole().catch(report);
}

export function launchApp(packageName: string) {
  Media.launchApp(packageName).catch((error: unknown) => {
    report(error);
    void store.refresh();
  });
}

export function openSystemSettings() {
  Media.openSystemSettings().catch(report);
}
