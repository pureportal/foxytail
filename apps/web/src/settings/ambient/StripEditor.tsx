import { useCallback, useState } from "react";
import {
  ambientFrame,
  ambientPanel,
  defaultPanel,
  frameSegments,
  layoutRuns,
  message,
  panelSegments,
  proportionalFrame,
  type AmbientController,
  type AmbientSegment,
} from "@foxytail/features";
import { Icon } from "../../Icon";
import { Modal } from "../../Modal";
import { Spinner } from "../../Spinner";
import { inspectWled } from "./desktopAmbient";
import { FrameFields } from "./FrameFields";
import { PanelFields } from "./PanelFields";
import { StripPicture } from "./StripPicture";
import { useStripPaint } from "./useStripPaint";

const shapes = [
  { id: "frame", label: "Around the screen" },
  { id: "panel", label: "Panel" },
] as const;

function AddressField({
  controller,
  change,
}: {
  controller: AmbientController;
  change: (controller: AmbientController) => void;
}) {
  const [host, setHost] = useState(controller.host);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState("");
  const commit = async () => {
    const next = host.trim();
    if (!next || next === controller.host) return setHost(controller.host);
    setChecking(true);
    setError("");
    try {
      const { ledCount, rgbw } = await inspectWled(next);
      change({ ...controller, host: next, ledCount, rgbw });
    } catch (failure) {
      setError(message(failure));
    } finally {
      setChecking(false);
    }
  };
  return (
    <label className="strip-address">
      <span>
        Address
        {checking && <Spinner label="Connecting" />}
      </span>
      <input
        value={host}
        spellCheck={false}
        disabled={checking}
        aria-invalid={error ? true : undefined}
        onChange={(event) => setHost(event.target.value)}
        onBlur={() => void commit()}
        onKeyDown={(event) => event.key === "Enter" && event.currentTarget.blur()}
      />
      <span role="alert" className="strip-field-error">
        {error}
      </span>
    </label>
  );
}

export function StripEditor({
  controller,
  change,
  guide,
  close,
}: {
  controller: AmbientController;
  change: (controller: AmbientController) => void;
  guide: () => void;
  close: () => void;
}) {
  const [name, setName] = useState(controller.name);
  const { segments, ledCount } = controller;
  const panel = ambientPanel(segments);
  const frame = ambientFrame(segments);
  const runs = useCallback(() => layoutRuns(segments), [segments]);
  useStripPaint(controller.id, runs);
  const arrange = (next: AmbientSegment[]) => change({ ...controller, segments: next });
  const shape = panel ? "panel" : "frame";
  return (
    <Modal title={controller.name} onClose={close} className="strip-editor-modal">
      <div className="strip-editor">
        <div className="strip-editor-picture">
          <StripPicture
            segments={segments}
            start={frame?.start}
            pick={frame ? (start) => arrange(frameSegments({ ...frame, start })) : undefined}
          />
          {!panel && (
            <button type="button" className="button-with-icon" onClick={guide}>
              <Icon name="lightbulb" />
              Set up with the lights
            </button>
          )}
        </div>
        <div className="strip-fields">
          <fieldset className="chips">
            <legend>Shape</legend>
            <div>
              {shapes.map(({ id, label }) => (
                <label key={id} className="chip">
                  <input
                    type="radio"
                    name="strip-shape"
                    checked={shape === id}
                    onChange={() =>
                      arrange(
                        id === "panel"
                          ? panelSegments(defaultPanel(ledCount))
                          : frameSegments(proportionalFrame(ledCount)),
                      )
                    }
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {panel && <PanelFields panel={panel} change={(next) => arrange(panelSegments(next))} />}
          {frame && (
            <FrameFields
              ledCount={ledCount}
              frame={frame}
              change={(next) => arrange(frameSegments(next))}
            />
          )}
          <div className="strip-identity">
            <label>
              Name
              <input
                value={name}
                maxLength={80}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => {
                  const next = name.trim() || controller.host;
                  setName(next);
                  if (next !== controller.name) change({ ...controller, name: next });
                }}
              />
            </label>
            <AddressField controller={controller} change={change} />
          </div>
        </div>
      </div>
    </Modal>
  );
}
