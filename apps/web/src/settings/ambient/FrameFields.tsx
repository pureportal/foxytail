import {
  ambientDepthLimit,
  ambientGapLimit,
  ambientHeading,
  ambientSideColors,
  ambientSides,
  isAmbientSide,
  ledMismatch,
  type AmbientFrame,
} from "@foxytail/features";
import type { CSSProperties } from "react";
import { Disclosure } from "../../Disclosure";
import { NumberInput } from "./NumberInput";

export function FrameFields({
  ledCount,
  frame,
  change,
}: {
  ledCount: number;
  frame: AmbientFrame;
  change: (frame: AmbientFrame) => void;
}) {
  return (
    <>
      <fieldset className="chips">
        <legend>Direction from the first LED</legend>
        <div>
          {[true, false].map((clockwise) => (
            <label key={String(clockwise)} className="chip">
              <input
                type="radio"
                name="strip-direction"
                checked={frame.clockwise === clockwise}
                onChange={() => change({ ...frame, clockwise })}
              />
              <span>{ambientHeading(frame.start, clockwise)}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className="strip-sides">
        <legend>LEDs</legend>
        <div>
          {ambientSides.map((side) => (
            <div
              key={side.id}
              className="strip-side"
              style={{ "--side-color": ambientSideColors[side.id] } as CSSProperties}
            >
              <NumberInput
                label={side.label}
                value={frame[side.id]}
                minimum={0}
                maximum={ledCount}
                change={(count) => change({ ...frame, [side.id]: count })}
              />
            </div>
          ))}
        </div>
        <p role="status" className="warning-text">
          {ledMismatch(ledCount, frame)}
        </p>
      </fieldset>
      <Disclosure label="More" expandedLabel="Less">
        <div className="strip-more">
          {isAmbientSide(frame.start) && (
            <NumberInput
              label="LEDs to the first corner"
              value={frame.lead}
              minimum={0}
              maximum={frame[frame.start]}
              change={(lead) => change({ ...frame, lead })}
            />
          )}
          <NumberInput
            label="Gap for the TV stand"
            unit="%"
            value={frame.gap}
            minimum={0}
            maximum={ambientGapLimit}
            step={5}
            change={(gap) => change({ ...frame, gap })}
          />
          <NumberInput
            label="Picture depth"
            unit="%"
            value={frame.depth}
            minimum={1}
            maximum={ambientDepthLimit}
            change={(depth) => change({ ...frame, depth })}
          />
        </div>
      </Disclosure>
    </>
  );
}
