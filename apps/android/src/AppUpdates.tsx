import { useEffect, useSyncExternalStore } from "react";
import { AppState, View } from "react-native";
import Media from "./specs/NativeMedia";
import { Button, Check, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { useDeviceSettings } from "./deviceSettingsContext";

type UpdateState = {
  version: string;
  automatic: boolean;
  status:
    | "idle"
    | "checking"
    | "downloading"
    | "ready"
    | "installing"
    | "confirmation"
    | "current"
    | "error";
  availableVersion: string | null;
  error: string | null;
  permission: boolean;
  playback: boolean;
};

let state: UpdateState = {
  version: "",
  automatic: true,
  status: "idle",
  availableVersion: null,
  error: null,
  permission: false,
  playback: false,
};
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => state;

export async function automaticUpdates() {
  const updates = JSON.parse(await Media.appUpdateState()) as { automatic: boolean };
  return updates.automatic;
}

export async function setAutomaticUpdates(enabled: boolean) {
  await Media.setAutomaticAppUpdates(enabled);
  await refreshAppUpdates();
}

async function refreshAppUpdates() {
  try {
    state = JSON.parse(await Media.appUpdateState()) as UpdateState;
    listeners.forEach((listener) => listener());
  } catch (error) {
    report(error);
  }
}

function report(error: unknown) {
  state = {
    ...state,
    error: error instanceof Error ? error.message : "Could not check for updates. Try again.",
  };
  listeners.forEach((listener) => listener());
}

async function run(action: () => Promise<void>) {
  try {
    await action();
    await refreshAppUpdates();
  } catch (error) {
    report(error);
  }
}

export function AppUpdates({ connected }: { connected: boolean }) {
  const update = useSyncExternalStore(subscribe, snapshot);
  useEffect(() => {
    const check = () => {
      if (connected && AppState.currentState === "active")
        void run(() => Media.checkAppUpdate(true));
    };
    void refreshAppUpdates();
    check();
    const foreground = AppState.addEventListener("change", (next) => {
      if (next === "active") check();
    });
    const checks = setInterval(check, 60_000);
    const progress = setInterval(() => {
      if (
        AppState.currentState === "active" &&
        ["checking", "downloading", "installing", "ready", "confirmation"].includes(state.status)
      )
        void refreshAppUpdates();
    }, 2_000);
    return () => {
      foreground.remove();
      clearInterval(checks);
      clearInterval(progress);
    };
  }, [connected]);
  if (update.status !== "ready" && update.status !== "confirmation") return null;
  return (
    <Button
      disabled={update.playback}
      title={
        update.playback
          ? "Stop playback to update"
          : update.permission
            ? `Install update${update.availableVersion ? ` ${update.availableVersion}` : ""}`
            : "Allow app updates"
      }
      action={() => void run(() => Media.installAppUpdate())}
    />
  );
}

export function AppUpdateSettings() {
  const styles = useStyles();
  const sync = useDeviceSettings();
  const update = useSyncExternalStore(subscribe, snapshot);
  const busy = ["checking", "downloading", "installing"].includes(update.status);
  return (
    <View style={styles.form}>
      <Text style={styles.text}>Version {update.version}</Text>
      <Check
        label="Automatic updates"
        value={update.automatic}
        change={(enabled) =>
          void run(async () => {
            await Media.setAutomaticAppUpdates(enabled);
            await sync?.sync();
          })
        }
      />
      <Button
        title="Check for updates"
        busy={busy}
        action={() => void run(() => Media.checkAppUpdate(false))}
      />
      {update.status === "checking" && <Text style={styles.text}>Checking for updates…</Text>}
      {update.status === "downloading" && <Text style={styles.text}>Downloading update…</Text>}
      {update.status === "installing" && <Text style={styles.text}>Installing update…</Text>}
      {update.status === "current" && <Text style={styles.text}>Up to date</Text>}
      {update.error && (
        <Text accessibilityRole="alert" style={styles.text}>
          {update.error}
        </Text>
      )}
    </View>
  );
}
