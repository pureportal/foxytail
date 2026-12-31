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
import { useState } from "react";
import { Button, useStyles } from "../../controls";
import { OptionStepper, Stepper } from "../../Stepper";
import { Text } from "../../ThemedText";

const percent = (value: number) => `${value}%`;

export function FrameFields({
  ledCount,
  frame,
  change,
}: {
  ledCount: number;
  frame: AmbientFrame;
  change: (frame: AmbientFrame) => void;
}) {
  const styles = useStyles();
  const [more, setMore] = useState(false);
  const directions = [true, false].map((clockwise) => ({
    id: clockwise,
    label: ambientHeading(frame.start, clockwise),
  }));
  return (
    <>
      <OptionStepper
        label="Direction from the first LED"
        value={frame.clockwise}
        options={directions}
        change={(clockwise) => change({ ...frame, clockwise })}
      />
      {ambientSides.map(({ id, label }) => (
        <Stepper
          key={id}
          label={`${label} LEDs`}
          mark={ambientSideColors[id]}
          value={frame[id]}
          minimum={0}
          maximum={ledCount}
          change={(count) => change({ ...frame, [id]: count })}
        />
      ))}
      <Text accessibilityLiveRegion="polite" style={styles.muted}>
        {ledMismatch(ledCount, frame) ?? " "}
      </Text>
      {more ? (
        <>
          {isAmbientSide(frame.start) && (
            <Stepper
              label="LEDs to the first corner"
              value={frame.lead}
              minimum={0}
              maximum={frame[frame.start]}
              change={(lead) => change({ ...frame, lead })}
            />
          )}
          <Stepper
            label="Gap for the TV stand"
            value={frame.gap}
            minimum={0}
            maximum={ambientGapLimit}
            step={5}
            format={percent}
            change={(gap) => change({ ...frame, gap })}
          />
          <Stepper
            label="Picture depth"
            value={frame.depth}
            minimum={1}
            maximum={ambientDepthLimit}
            format={percent}
            change={(depth) => change({ ...frame, depth })}
          />
        </>
      ) : (
        <Button title="More" icon="filter" action={() => setMore(true)} />
      )}
    </>
  );
}
