import { useEffect, useEffectEvent, useState } from "react";
import { ambientModes, type AmbientSettings } from "@foxytail/features";
import { readAmbientSettings, saveAmbientSettings } from "./desktopAmbient";

const off = "off";

export function AmbientPlayerSetting({ onError }: { onError: (error: unknown) => void }) {
  const [settings, setSettings] = useState<AmbientSettings | null>(null);
  const failed = useEffectEvent(onError);
  useEffect(() => {
    let live = true;
    readAmbientSettings().then((loaded) => live && setSettings(loaded), failed);
    return () => {
      live = false;
    };
  }, []);
  if (!settings?.controllers.length) return null;
  const change = (next: AmbientSettings) => {
    setSettings(next);
    saveAmbientSettings(next).catch(onError);
  };
  return (
    <>
      <label>
        Ambient light
        <select
          aria-label="Ambient light"
          value={settings.enabled ? settings.mode : off}
          onChange={(event) => {
            const value = event.target.value;
            change(
              value === off
                ? { ...settings, enabled: false }
                : { ...settings, enabled: true, mode: value as AmbientSettings["mode"] },
            );
          }}
        >
          <option value={off}>Off</option>
          {ambientModes.map((mode) => (
            <option key={mode.id} value={mode.id}>
              {mode.label}
            </option>
          ))}
        </select>
      </label>
      {settings.enabled && (
        <div className="player-adjustments">
          <label>
            <span>Light brightness</span>
            <input
              type="range"
              min={10}
              max={100}
              step={10}
              value={settings.brightness}
              onChange={(event) => change({ ...settings, brightness: Number(event.target.value) })}
            />
            <output>{settings.brightness}%</output>
          </label>
        </div>
      )}
    </>
  );
}
