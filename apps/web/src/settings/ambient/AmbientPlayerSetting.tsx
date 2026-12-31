import { ambientModes, type AmbientSettings } from "@foxytail/features";
import type { AmbientPlayer } from "./useAmbientPlayer";

const off = "off";

export function AmbientPlayerSetting({ settings, change }: AmbientPlayer) {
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
