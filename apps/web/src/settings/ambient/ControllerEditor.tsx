import { useEffect, useState } from "react";
import {
  ambientSegmentLabel,
  newSegment,
  type AmbientController,
  type AmbientSegment,
} from "@foxytail/features";
import { useConfirm } from "../../Confirmation";
import { Icon } from "../../Icon";
import { Modal } from "../../Modal";
import { FrameSetup } from "./FrameSetup";
import { LayoutPreview } from "./LayoutPreview";
import { SegmentFields } from "./SegmentFields";
import { highlightLeds } from "./desktopAmbient";

const segmentLimit = 32;

export function ControllerEditor({
  controller,
  change,
  remove,
  close,
}: {
  controller: AmbientController;
  change: (controller: AmbientController) => void;
  remove: () => void;
  close: () => void;
}) {
  const confirm = useConfirm();
  const [selected, setSelected] = useState(0);
  const [framing, setFraming] = useState(false);
  const segment = controller.segments[selected];
  const start = segment?.start ?? 0;
  const count = segment?.count ?? 0;
  useEffect(() => {
    highlightLeds(controller.id, start, count);
    return () => highlightLeds(controller.id, 0, 0);
  }, [controller.id, start, count]);
  const changeSegment = (next: AmbientSegment) =>
    change({
      ...controller,
      segments: controller.segments.map((entry, index) => (index === selected ? next : entry)),
    });
  return (
    <Modal title={controller.name} onClose={close} className="ambient-editor-modal">
      <div className="ambient-editor">
        <div className="ambient-editor-preview">
          <LayoutPreview controller={controller} selected={selected} select={setSelected} />
          <p className="muted">
            {[
              controller.host,
              `${controller.ledCount} LEDs`,
              controller.rgbw ? "RGBW" : "RGB",
            ].join(" · ")}
          </p>
        </div>
        <div className="ambient-fields">
          <div className="row">
            <button type="button" className="button-with-icon" onClick={() => setFraming(true)}>
              <Icon name="edit" />
              Frame
            </button>
            <button
              type="button"
              className="button-with-icon"
              disabled={controller.segments.length >= segmentLimit}
              onClick={() => {
                change({
                  ...controller,
                  segments: [...controller.segments, newSegment(controller)],
                });
                setSelected(controller.segments.length);
              }}
            >
              <Icon name="plus" />
              Add segment
            </button>
            <button
              type="button"
              className="danger button-with-icon"
              onClick={async () => {
                if (await confirm(`Remove ${controller.name}?`, "Remove controller")) remove();
              }}
            >
              <Icon name="trash" />
              Remove controller
            </button>
          </div>
          {controller.segments.length > 1 && (
            <fieldset className="chips">
              <legend>Segments</legend>
              <div>
                {controller.segments.map((entry, index) => (
                  <label key={index} className="chip">
                    <input
                      type="radio"
                      name="ambient-segment"
                      checked={index === selected}
                      onChange={() => setSelected(index)}
                    />
                    <span>{ambientSegmentLabel(entry)}</span>
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {segment && (
            <SegmentFields
              key={selected}
              controller={controller}
              segment={segment}
              change={changeSegment}
              remove={() => {
                change({
                  ...controller,
                  segments: controller.segments.filter((_, index) => index !== selected),
                });
                setSelected(Math.max(0, selected - 1));
              }}
            />
          )}
        </div>
      </div>
      {framing && (
        <FrameSetup
          controller={controller}
          apply={(next) => {
            change(next);
            setSelected(0);
          }}
          close={() => setFraming(false)}
        />
      )}
    </Modal>
  );
}
