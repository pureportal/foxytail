import { useState } from "react";
import {
  ambientCorners,
  frameSegments,
  proportionalFrame,
  type AmbientController,
  type AmbientFrame,
} from "@foxytail/features";
import { Modal } from "../../Modal";
import { NumberInput } from "./NumberInput";

const sides = [
  ["top", "Top"],
  ["right", "Right"],
  ["bottom", "Bottom"],
  ["left", "Left"],
] as const;

export function FrameSetup({
  controller,
  apply,
  close,
}: {
  controller: AmbientController;
  apply: (controller: AmbientController) => void;
  close: () => void;
}) {
  const [frame, setFrame] = useState<AmbientFrame>(() => proportionalFrame(controller.ledCount));
  const total = frame.top + frame.right + frame.bottom + frame.left;
  return (
    <Modal title="Frame" onClose={close} className="ambient-frame-modal">
      <div className="ambient-fields">
        <div className="ambient-field-row">
          {sides.map(([side, label]) => (
            <NumberInput
              key={side}
              label={label}
              value={frame[side]}
              minimum={0}
              maximum={controller.ledCount}
              change={(count) => setFrame({ ...frame, [side]: count })}
            />
          ))}
        </div>
        <div className="ambient-field-row">
          <label>
            First LED
            <select
              value={frame.corner}
              onChange={(event) =>
                setFrame({ ...frame, corner: event.target.value as AmbientFrame["corner"] })
              }
            >
              {ambientCorners.map((corner) => (
                <option key={corner.id} value={corner.id}>
                  {corner.label}
                </option>
              ))}
            </select>
          </label>
          <NumberInput
            label="Depth"
            unit="%"
            value={frame.depth}
            minimum={1}
            maximum={50}
            change={(depth) => setFrame({ ...frame, depth })}
          />
        </div>
        <label>
          <input
            type="checkbox"
            checked={frame.clockwise}
            onChange={(event) => setFrame({ ...frame, clockwise: event.target.checked })}
          />
          Clockwise
        </label>
        <div className="modal-actions">
          <button
            type="button"
            className="primary"
            disabled={total === 0 || total > controller.ledCount}
            onClick={() => {
              apply({ ...controller, segments: frameSegments(frame) });
              close();
            }}
          >
            {`Apply ${total} of ${controller.ledCount} LEDs`}
          </button>
        </div>
      </div>
    </Modal>
  );
}
