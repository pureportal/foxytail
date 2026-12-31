import { useMemo, useState } from "react";
import {
  ambientHeading,
  frameSegments,
  guideBack,
  guideQuestion,
  guideRuns,
  guideStep,
  startGuide,
  type AmbientController,
  type AmbientGuide,
  type AmbientSegment,
  type AmbientSpot,
} from "@foxytail/features";
import { Icon } from "../../Icon";
import { Modal } from "../../Modal";
import { StripPicture } from "./StripPicture";
import { useStripPaint } from "./useStripPaint";

function DirectionStep({
  start,
  choose,
}: {
  start: AmbientSpot;
  choose: (clockwise: boolean) => void;
}) {
  return (
    <div className="strip-guide-choices">
      {[true, false].map((clockwise) => (
        <button key={String(clockwise)} type="button" onClick={() => choose(clockwise)}>
          {ambientHeading(start, clockwise)}
        </button>
      ))}
    </div>
  );
}

function CornerStep({
  led,
  minimum,
  maximum,
  move,
}: {
  led: number;
  minimum: number;
  maximum: number;
  move: (led: number) => void;
}) {
  return (
    <div className="strip-guide-corner">
      <button
        type="button"
        className="icon-button"
        aria-label="One LED back"
        disabled={led <= minimum}
        onClick={() => move(led - 1)}
      >
        <Icon name="minus" />
      </button>
      <input
        type="range"
        aria-label="LED"
        autoFocus
        min={minimum}
        max={maximum}
        value={led}
        onChange={(event) => move(Number(event.target.value))}
      />
      <button
        type="button"
        className="icon-button"
        aria-label="One LED forward"
        disabled={led >= maximum}
        onClick={() => move(led + 1)}
      >
        <Icon name="plus" />
      </button>
      <output>{led}</output>
    </div>
  );
}

export function StripGuide({
  controller,
  finish,
  close,
}: {
  controller: AmbientController;
  finish: (segments: AmbientSegment[]) => void;
  close: () => void;
}) {
  const [guide, setGuide] = useState(() => startGuide(controller.ledCount));
  const [moved, setMoved] = useState<number | null>(null);
  const step = useMemo(() => guideStep(guide), [guide]);
  const led = step.kind === "corner" ? (moved ?? step.led) : 0;
  const runs = useMemo(
    () => guideRuns(controller.ledCount, step, led),
    [controller.ledCount, step, led],
  );
  useStripPaint(controller.id, runs, step.kind === "direction");
  const advance = (next: AmbientGuide) => {
    setMoved(null);
    setGuide(next);
  };
  return (
    <Modal title={controller.name} onClose={close} className="strip-guide-modal">
      <div className="strip-guide">
        <h3 aria-live="polite">{guideQuestion(step)}</h3>
        <StripPicture
          segments={step.kind === "check" ? frameSegments(step.frame) : []}
          start={guide.start}
          target={
            step.kind === "corner"
              ? step.corner
              : step.kind === "direction"
                ? guide.start!
                : undefined
          }
          pick={step.kind === "start" ? (start) => advance({ ...guide, start }) : undefined}
        />
        <div className="strip-guide-controls">
          {step.kind === "direction" && (
            <DirectionStep
              start={guide.start!}
              choose={(clockwise) => advance({ ...guide, clockwise })}
            />
          )}
          {step.kind === "corner" && (
            <CornerStep
              key={step.corner}
              led={led}
              minimum={(guide.corners.at(-1) ?? 0) + 1}
              maximum={controller.ledCount}
              move={setMoved}
            />
          )}
        </div>
        <div className="modal-actions">
          {step.kind === "start" ? (
            <button type="button" onClick={close}>
              Cancel
            </button>
          ) : (
            <button type="button" onClick={() => advance(guideBack(guide))}>
              Back
            </button>
          )}
          {step.kind === "corner" && (
            <button
              type="button"
              className="primary"
              onClick={() => advance({ ...guide, corners: [...guide.corners, led] })}
            >
              Next
            </button>
          )}
          {step.kind === "check" && (
            <button
              type="button"
              className="primary"
              autoFocus
              onClick={() => finish(frameSegments(step.frame))}
            >
              Done
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}
