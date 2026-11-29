import {
  offlineQualityLabels,
  type OfflineQuality,
  type OfflineSettings,
} from "@foxytail/features";
import { Check } from "../controls";
import { Choice } from "../Choice";

export function OfflineSettingsFields({
  settings,
  change,
  wifiSetting = true,
}: {
  settings: OfflineSettings;
  change: (settings: OfflineSettings) => void;
  wifiSetting?: boolean;
}) {
  return (
    <>
      <Choice
        label="Video quality"
        options={Object.entries(offlineQualityLabels).map(([id, label]) => ({
          id,
          label,
        }))}
        value={settings.quality}
        change={(quality) => change({ ...settings, quality: quality as OfflineQuality })}
      />
      {wifiSetting && (
        <Check
          label="Download on Wi-Fi only"
          value={settings.wifi_only}
          change={(wifi_only) => change({ ...settings, wifi_only })}
        />
      )}
      <Check
        label="Replace watched episodes with the next one"
        value={settings.smart_downloads}
        change={(smart_downloads) => change({ ...settings, smart_downloads })}
      />
    </>
  );
}
