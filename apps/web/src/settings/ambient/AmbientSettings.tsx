import { useEffect, useState } from "react";
import {
  ambientModes,
  ambientSmoothingLevels,
  type AmbientController,
  type AmbientSettings as Settings,
} from "@foxytail/features";
import { useConfirm } from "../../Confirmation";
import { useDeviceSettings } from "../../deviceSettings";
import { Icon } from "../../Icon";
import { PageSpinner } from "../../Spinner";
import { SwitchRow } from "../SwitchRow";
import { AddStrip } from "./AddStrip";
import { AmbientTest } from "./AmbientTest";
import { readAmbientSettings, saveAmbientSettings } from "./desktopAmbient";
import { StripCard } from "./StripCard";
import { StripEditor } from "./StripEditor";
import { StripGuide } from "./StripGuide";
import "../../chips.css";
import "./ambient.css";

type Task =
  | { kind: "add" }
  | { kind: "edit"; id: string }
  | { kind: "guide"; id: string }
  | { kind: "test" };

export function AmbientFields({
  settings,
  change,
}: {
  settings: Settings;
  change: (settings: Settings) => void;
}) {
  return (
    <section className="settings-section ambient-settings">
      <div className="setting-rows">
        <SwitchRow
          label="Ambient light"
          checked={settings.enabled}
          onChange={(enabled) => change({ ...settings, enabled })}
        />
        <SwitchRow
          label="Ignore black bars"
          checked={settings.blackBars}
          disabled={!settings.enabled}
          onChange={(blackBars) => change({ ...settings, blackBars })}
        />
      </div>
      <fieldset className="chips" disabled={!settings.enabled}>
        <legend>Light up for</legend>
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
      <fieldset className="chips" disabled={!settings.enabled}>
        <legend>Smoothing</legend>
        <div>
          {ambientSmoothingLevels.map((level) => (
            <label key={level.value} className="chip">
              <input
                type="radio"
                name="ambient-smoothing"
                checked={settings.smoothingMs === level.value}
                onChange={() => change({ ...settings, smoothingMs: level.value })}
              />
              <span>{level.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
    </section>
  );
}

export function AmbientSettings({ run }: { run: (work: () => Promise<void>) => Promise<void> }) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [task, setTask] = useState<Task | null>(null);
  const confirm = useConfirm();
  const sync = useDeviceSettings();
  useEffect(() => {
    const load = () => void run(async () => setSettings(await readAmbientSettings()));
    load();
    return sync?.subscribe(load);
  }, [run, sync]);
  if (!settings) return <PageSpinner label="Loading ambient light" />;
  const { controllers } = settings;
  const change = (next: Settings) => {
    setSettings(next);
    void run(async () => {
      await saveAmbientSettings(next);
      await sync?.sync();
    });
  };
  const changeStrip = (next: AmbientController) =>
    change({
      ...settings,
      controllers: controllers.map((entry) => (entry.id === next.id ? next : entry)),
    });
  const remove = async (controller: AmbientController) => {
    if (await confirm(`Remove ${controller.name}?`, "Remove"))
      change({
        ...settings,
        controllers: controllers.filter((entry) => entry.id !== controller.id),
      });
  };
  const close = () => setTask(null);
  const strip =
    task?.kind === "edit" || task?.kind === "guide"
      ? controllers.find((controller) => controller.id === task.id)
      : undefined;
  return (
    <div className="settings-list">
      {controllers.length > 0 && <AmbientFields settings={settings} change={change} />}
      <section className="settings-section strips">
        <div className="settings-heading">
          <h3>LED strips</h3>
          {controllers.length > 0 && (
            <button
              type="button"
              className="button-with-icon"
              onClick={() => setTask({ kind: "test" })}
            >
              <Icon name="play" />
              Test
            </button>
          )}
          <button
            type="button"
            className={controllers.length ? "button-with-icon" : "button-with-icon primary"}
            onClick={() => setTask({ kind: "add" })}
          >
            <Icon name="plus" />
            Add strip
          </button>
        </div>
        {controllers.length > 0 && (
          <ul>
            {controllers.map((controller) => (
              <StripCard
                key={controller.id}
                controller={controller}
                edit={() => setTask({ kind: "edit", id: controller.id })}
                guide={() => setTask({ kind: "guide", id: controller.id })}
                remove={() => void remove(controller)}
              />
            ))}
          </ul>
        )}
      </section>
      {task?.kind === "add" && (
        <AddStrip
          existing={controllers.map((controller) => controller.host)}
          add={(controller) => {
            change({
              ...settings,
              controllers: [
                ...controllers.filter((entry) => entry.id !== controller.id),
                controller,
              ],
            });
            const panel = controller.segments.some((segment) => segment.area.kind === "grid");
            setTask({ kind: panel ? "edit" : "guide", id: controller.id });
          }}
          close={close}
        />
      )}
      {strip && task?.kind === "guide" && (
        <StripGuide
          controller={strip}
          finish={(segments) => {
            changeStrip({ ...strip, segments });
            close();
          }}
          close={close}
        />
      )}
      {strip && task?.kind === "edit" && (
        <StripEditor
          controller={strip}
          change={changeStrip}
          guide={() => setTask({ kind: "guide", id: strip.id })}
          close={close}
        />
      )}
      {task?.kind === "test" && (
        <AmbientTest
          settings={settings}
          change={change}
          onError={(error) =>
            void run(() => {
              throw error;
            })
          }
          close={close}
        />
      )}
    </div>
  );
}
