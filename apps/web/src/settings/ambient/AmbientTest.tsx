import {
  ambientDelayLimit,
  AmbientFlashTimer,
  ambientPatterns,
  type AmbientPattern,
  type AmbientSettings,
} from "@foxytail/features";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Icon } from "../../Icon";
import { saveAmbientSettings } from "./desktopAmbient";
import { NumberInput } from "./NumberInput";
import { PatternCanvas } from "./PatternCanvas";
import { TestStats } from "./TestStats";
import { useTestStats } from "./useTestStats";
import "./ambient-test.css";

const delayStep = 10;

export function AmbientTest({
  settings,
  change,
  onError,
  close,
}: {
  settings: AmbientSettings;
  change: (settings: AmbientSettings) => void;
  onError: (error: unknown) => void;
  close: () => void;
}) {
  const screen = useRef<HTMLDivElement>(null);
  const [pattern, setPattern] = useState<AmbientPattern>("wheel");
  const [timer, setTimer] = useState(() => new AmbientFlashTimer());
  const [delayMs, setDelayMs] = useState(settings.delayMs);
  const { stats, measured, reaches } = useTestStats(settings.controllers, timer, onError);
  const leave = useEffectEvent(close);
  const failed = useEffectEvent(onError);
  const light = useEffectEvent(() => {
    saveAmbientSettings({ ...settings, delayMs, enabled: true }).catch(failed);
  });
  const keep = useEffectEvent(() => change({ ...settings, delayMs }));
  useEffect(() => light(), [delayMs]);
  useEffect(() => () => keep(), []);
  useEffect(() => {
    const element = screen.current!;
    const app = document.getElementById("root")!;
    const trigger = document.activeElement;
    app.inert = true;
    app.dataset.covered = "";
    element.querySelector<HTMLInputElement>("input:checked")?.focus();
    const left = () => {
      if (!document.fullscreenElement) leave();
    };
    const requested = element
      .requestFullscreen()
      .then(() => document.addEventListener("fullscreenchange", left), failed);
    return () => {
      app.inert = false;
      delete app.dataset.covered;
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true });
      void requested.then(() => {
        document.removeEventListener("fullscreenchange", left);
        if (document.fullscreenElement === element) return document.exitFullscreen();
      });
    };
  }, []);
  return createPortal(
    <div
      ref={screen}
      className="ambient-test"
      role="dialog"
      aria-modal="true"
      aria-label="Ambient light test"
      onKeyDown={(event) => event.key === "Escape" && close()}
    >
      <PatternCanvas pattern={pattern} timer={timer} />
      <div className="test-card">
        <TestStats
          controllers={settings.controllers}
          stats={stats}
          reaches={reaches}
          measured={pattern === "flash" ? measured : null}
          heldBack={delayMs}
        />
        <fieldset className="chips">
          <legend className="sr-only">Pattern</legend>
          <div>
            {ambientPatterns.map(({ id, label }) => (
              <label key={id} className="chip">
                <input
                  type="radio"
                  name="ambient-pattern"
                  checked={pattern === id}
                  onChange={() => {
                    setTimer(new AmbientFlashTimer());
                    setPattern(id);
                  }}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="test-footer">
          <NumberInput
            label="Hold back lights"
            unit="ms"
            value={delayMs}
            minimum={0}
            maximum={ambientDelayLimit}
            step={delayStep}
            change={setDelayMs}
          />
          <button type="button" className="button-with-icon" onClick={close}>
            <Icon name="close" />
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
