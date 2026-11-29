import { useId } from "react";
import {
  offlineQualityLabels,
  type OfflineQuality,
  type OfflineSettings,
} from "@foxytail/features";

export function OfflineSettingsFields({
  settings,
  wifiSetting,
  change,
}: {
  settings: OfflineSettings;
  wifiSetting: boolean;
  change: (settings: OfflineSettings) => void;
}) {
  const id = useId();
  return (
    <>
      <label htmlFor={`${id}-quality`}>
        Video quality
        <select
          id={`${id}-quality`}
          value={settings.quality}
          onChange={(event) =>
            change({
              ...settings,
              quality: event.target.value as OfflineQuality,
            })
          }
        >
          {Object.entries(offlineQualityLabels).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label>
        <input
          type="checkbox"
          checked={settings.smart_downloads}
          onChange={(event) => change({ ...settings, smart_downloads: event.target.checked })}
        />
        Replace watched episodes with the next one
      </label>
      {wifiSetting && (
        <label>
          <input
            type="checkbox"
            checked={settings.wifi_only}
            onChange={(event) => change({ ...settings, wifi_only: event.target.checked })}
          />
          Download on Wi-Fi only
        </label>
      )}
    </>
  );
}
