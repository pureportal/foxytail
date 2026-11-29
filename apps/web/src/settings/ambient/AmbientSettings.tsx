import { useEffect, useState } from "react";
import {
  ambientModes,
  ambientSmoothingLevels,
  type AmbientController,
  type AmbientSettings as Settings,
} from "@foxytail/features";
import { Icon } from "../../Icon";
import { AddController } from "./AddController";
import { ControllerEditor } from "./ControllerEditor";
import { readAmbientSettings, saveAmbientSettings } from "./desktopAmbient";
import { useDeviceSettings } from "../../deviceSettings";
import "./ambient.css";

export function AmbientFields({
  settings,
  change,
}: {
  settings: Settings;
  change: (settings: Settings) => void;
}) {
  return (
    <section className="settings-section ambient-settings">
      <h2>Ambient light</h2>
      <label>
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(event) => change({ ...settings, enabled: event.target.checked })}
        />
        Enabled
      </label>
      <fieldset className="chips" disabled={!settings.enabled}>
        <legend>Source</legend>
        <div>
          {ambientModes.map((mode) => (
            <label key={mode.id} className="chip">
              <input
                type="radio"
                name="ambient-mode"
                checked={settings.mode === mode.id}
                onChange={() => change({ ...settings, mode: mode.id })}
              />
              <span>{mode.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="ambient-field-row">
        <label className="ambient-range">
          Brightness
          <span>
            <input
              type="range"
              min={10}
              max={100}
              step={10}
              value={settings.brightness}
              disabled={!settings.enabled}
              onChange={(event) => change({ ...settings, brightness: Number(event.target.value) })}
            />
            <output>{settings.brightness}%</output>
          </span>
        </label>
        <label>
          Smoothing
          <select
            value={settings.smoothingMs}
            disabled={!settings.enabled}
            onChange={(event) => change({ ...settings, smoothingMs: Number(event.target.value) })}
          >
            {ambientSmoothingLevels.map((level) => (
              <option key={level.value} value={level.value}>
                {level.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <input
          type="checkbox"
          checked={settings.blackBars}
          disabled={!settings.enabled}
          onChange={(event) => change({ ...settings, blackBars: event.target.checked })}
        />
        Ignore black bars
      </label>
    </section>
  );
}

export function AmbientSettings({ run }: { run: (work: () => Promise<void>) => Promise<void> }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const sync = useDeviceSettings();
  useEffect(() => {
    const load = () => void run(async () => setSettings(await readAmbientSettings()));
    load();
    return sync?.subscribe(load);
  }, [run, sync]);
  if (!settings) return null;
  const change = (next: Settings) => {
    setSettings(next);
    void run(async () => {
      await saveAmbientSettings(next);
      await sync?.sync();
    });
  };
  const changeController = (next: AmbientController) =>
    change({
      ...settings,
      controllers: settings.controllers.map((entry) => (entry.id === next.id ? next : entry)),
    });
  const edited = settings.controllers.find((controller) => controller.id === editing);
  return (
    <>
      <AmbientFields settings={settings} change={change} />
      <section className="settings-list">
        <div className="section-heading">
          <h2>Controllers</h2>
          <button type="button" className="button-with-icon" onClick={() => setAdding(true)}>
            <Icon name="plus" />
            Add controller
          </button>
        </div>
        {settings.controllers.length > 0 && (
          <ul className="device-list">
            {settings.controllers.map((controller) => (
              <li key={controller.id}>
                <Icon name="lightbulb" />
                <div className="device-name">
                  <strong>{controller.name}</strong>
                  <span>{`${controller.host} · ${controller.ledCount} LEDs`}</span>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Edit ${controller.name}`}
                  onClick={() => setEditing(controller.id)}
                >
                  <Icon name="edit" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {adding && (
        <AddController
          existing={settings.controllers.map((controller) => controller.host)}
          add={(controller) => {
            change({ ...settings, controllers: [...settings.controllers, controller] });
            setAdding(false);
            setEditing(controller.id);
          }}
          close={() => setAdding(false)}
        />
      )}
      {edited && (
        <ControllerEditor
          controller={edited}
          change={changeController}
          remove={() => {
            setEditing(null);
            change({
              ...settings,
              controllers: settings.controllers.filter((entry) => entry.id !== edited.id),
            });
          }}
          close={() => setEditing(null)}
        />
      )}
    </>
  );
}
