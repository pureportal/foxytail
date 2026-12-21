import { useEffect, useRef, useState } from "react";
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
import { SectionSpinner } from "../Spinner";
import { OfflineSettingsFields } from "../offline/OfflineSettingsFields";
import { AmbientFields } from "./ambient/AmbientSettings";
import { PlaybackFields } from "./Playback";

export function RemoteDeviceSettings({ api, device }: { api: Api; device: Device }) {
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
  if (!saved)
    return error ? (
      <p role="alert" className="form-error">
        {error}
      </p>
    ) : (
      <SectionSpinner label="Loading" />
    );
  const { playback, offline, ambient, updates } = saved.settings;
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
  return (
    <div className="settings-panel remote-device-settings">
      {playback && (
        <PlaybackFields
          preferences={localPlayback(playback)}
          bufferLimited={saved.bufferLimited}
          systemSubtitles={saved.platform !== "windows"}
          onChange={(next) => save({ playback: devicePlayback(next) })}
        />
      )}
      {offline && (
        <section className="settings-section offline-settings">
          <h2>Downloads</h2>
          <OfflineSettingsFields
            settings={localOffline(offline)}
            wifiSetting={saved.platform !== "windows"}
            change={(next) => save({ offline: deviceOffline(next) })}
          />
        </section>
      )}
      {ambient && (
        <AmbientFields
          settings={localAmbient(ambient)}
          change={(next) => save({ ambient: deviceAmbient(next) })}
        />
      )}
      {updates && (
        <section className="settings-section">
          <h2>App updates</h2>
          <label className="playback-settings-toggle">
            <input
              type="checkbox"
              checked={updates.automatic}
              onChange={(event) => save({ updates: { automatic: event.target.checked } })}
            />
            Automatic updates
          </label>
        </section>
      )}
      {error && (
        <p role="alert" className="form-error">
          {error}
        </p>
      )}
    </div>
  );
}
