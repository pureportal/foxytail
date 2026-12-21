import { useEffect, useRef, useState } from "react";
import { ScrollView } from "react-native";
import { get_device_settings, update_device_settings, type Api } from "@foxytail/sdk";
import type { Device } from "@foxytail/contracts";
import {
  deviceAmbient,
  deviceOffline,
  devicePlayback,
  localAmbient,
  localOffline,
  localPlayback,
  message,
  orMissing,
  type DeviceSettings,
  type DeviceSettingsSections,
} from "@foxytail/features";
import { Check, Loading, useStyles } from "./controls";
import { Text } from "./ThemedText";
import { ThemedModal } from "./ThemedModal";
import { OfflineSettingsFields } from "./offline/OfflineSettingsFields";
import type { PlaybackPreferences } from "./playbackPreferences";
import { PlaybackFields } from "./settings/Playback";
import { AmbientFields } from "./settings/ambient/AmbientSettings";

export function RemoteDeviceSettings({
  api,
  device,
  run,
  close,
}: {
  api: Api;
  device: Device;
  run: (work: () => Promise<void>) => Promise<void>;
  close: () => void;
}) {
  const styles = useStyles();
  const [saved, setSaved] = useState<DeviceSettings | null>(null);
  const [error, setError] = useState("");
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(() => {
    let active = true;
    orMissing(get_device_settings(api, { id: device.id })).then(
      (found) => active && setSaved(found),
      (failure: unknown) => active && setError(message(failure)),
    );
    return () => {
      active = false;
    };
  }, [api, device.id]);
  const save = (changes: DeviceSettingsSections) => {
    setSaved(
      (current) =>
        current && {
          ...current,
          settings: { ...current.settings, ...changes },
        },
    );
    setError("");
    const request = saving.current.then(() =>
      update_device_settings(api, { id: device.id }, changes),
    );
    saving.current = request.then(setSaved, (failure: unknown) => setError(message(failure)));
  };
  const section = (title: string) => (
    <Text accessibilityRole="header" style={styles.section}>
      {title}
    </Text>
  );
  const settings = saved?.settings;
  return (
    <ThemedModal title={`${device.name} settings`} close={close} size="full">
      <ScrollView contentContainerStyle={[styles.form, { maxWidth: 760 }]}>
        {!saved && !error && <Loading />}
        {settings?.playback && (
          <PlaybackFields
            preferences={localPlayback(settings.playback) as PlaybackPreferences}
            change={(next) => save({ playback: devicePlayback(next) })}
            run={run}
            bufferLimited={saved!.bufferLimited}
            local={false}
            systemSubtitles={saved!.platform !== "windows"}
          />
        )}
        {settings?.offline && (
          <>
            {section("Downloads")}
            <OfflineSettingsFields
              settings={localOffline(settings.offline)}
              change={(next) => save({ offline: deviceOffline(next) })}
              wifiSetting={saved!.platform !== "windows"}
            />
          </>
        )}
        {settings?.ambient && (
          <>
            {section("Ambient light")}
            <AmbientFields
              settings={localAmbient(settings.ambient)}
              change={(next) => save({ ambient: deviceAmbient(next) })}
            />
          </>
        )}
        {settings?.updates && (
          <>
            {section("App updates")}
            <Check
              label="Automatic updates"
              value={settings.updates.automatic}
              change={(automatic) => save({ updates: { automatic } })}
            />
          </>
        )}
        {error !== "" && (
          <Text accessibilityRole="alert" style={styles.text}>
            {error}
          </Text>
        )}
      </ScrollView>
    </ThemedModal>
  );
}
