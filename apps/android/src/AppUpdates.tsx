import { useSyncExternalStore } from "react";
import { ActivityIndicator, AppState, View } from "react-native";
import Media from "./specs/NativeMedia";
import { Button, Check, IconButton, useStyles } from "./controls";
import { ErrorNotice } from "./Notices";
import { Text } from "./ThemedText";
import { usePalette } from "./palette";
import { textStyles } from "./typography";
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
  required: boolean;
  error: string | null;
  permission: boolean;
  playback: boolean;
};

const progress: Partial<Record<UpdateState["status"], string>> = {
  checking: "Checking for updates…",
  downloading: "Downloading update…",
  installing: "Installing update…",
};

let server: string | undefined;
let state: UpdateState = {
  version: "",
  automatic: true,
  status: "idle",
  availableVersion: null,
  required: false,
  error: null,
  permission: false,
  playback: false,
};
const listeners = new Set<() => void>();
export const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const snapshot = () => state;
export const updateRequired = () => state.required;

export async function automaticUpdates() {
  const updates = JSON.parse(await Media.appUpdateState()) as {
    automatic: boolean;
  };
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

async function checkForUpdate(automatic: boolean) {
  if (server) await Media.checkAppUpdate(server, automatic);
}

export function watchAppUpdates(origin: string | undefined) {
  server = origin;
  const check = () => {
    if (AppState.currentState === "active") void run(() => checkForUpdate(true));
  };
  check();
  const foreground = AppState.addEventListener("change", (next) => {
    if (next === "active") check();
  });
  const checks = setInterval(check, 60_000);
  const refreshes = setInterval(() => {
    if (
      AppState.currentState === "active" &&
      ["checking", "downloading", "installing", "ready", "confirmation"].includes(state.status)
    )
      void refreshAppUpdates();
  }, 2_000);
  return () => {
    foreground.remove();
    clearInterval(checks);
    clearInterval(refreshes);
  };
}

export function RequiredAppUpdate() {
  const palette = usePalette();
  const update = useSyncExternalStore(subscribe, snapshot);
  const label = progress[update.status];
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: 20 }}>
      <Text accessibilityRole="header" style={textStyles.title}>
        Update Foxytail
      </Text>
      {label ? (
        <>
          <ActivityIndicator size="large" color={palette.accent} />
          <Text accessibilityLiveRegion="polite" style={textStyles.body}>
            {label}
          </Text>
        </>
      ) : update.error ? (
        <>
          <Text accessibilityRole="alert" style={[textStyles.body, { color: palette.danger }]}>
            {update.error}
          </Text>
          <Button
            preferredFocus
            primary
            title="Try again"
            action={() => void run(() => checkForUpdate(false))}
          />
        </>
      ) : (
        <Button
          preferredFocus
          primary
          title={update.permission ? "Install update" : "Allow app updates"}
          action={() =>
            void run(async () => {
              await Media.stop();
              await Media.installAppUpdate();
            })
          }
        />
      )}
    </View>
  );
}

export function AppUpdateButton() {
  const update = useSyncExternalStore(subscribe, snapshot);
  if (update.status !== "ready" && update.status !== "confirmation") return null;
  return (
    <IconButton
      icon="download"
      active
      disabled={update.playback}
      label={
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
  const label = progress[update.status];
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
      <View style={[styles.row, { flexWrap: "nowrap", gap: 12 }]}>
        <Button
          title="Check for updates"
          busy={label !== undefined}
          action={() => void run(() => checkForUpdate(false))}
        />
        <Text accessibilityLiveRegion="polite" numberOfLines={2} style={[styles.text, { flex: 1 }]}>
          {label ?? (update.status === "current" ? "Up to date" : "")}
        </Text>
      </View>
      {update.error && <ErrorNotice message={update.error} />}
    </View>
  );
}
