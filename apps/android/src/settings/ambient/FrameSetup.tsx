import { useState } from "react";
import { View } from "react-native";
import {
  ambientCorners,
  frameSegments,
  proportionalFrame,
  type AmbientController,
  type AmbientFrame,
} from "@foxytail/features";
import { Button, Check, useStyles } from "../../controls";
import { ThemedModal } from "../../ThemedModal";
import { OptionStepper, Stepper } from "../../Stepper";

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
  const styles = useStyles();
  const [frame, setFrame] = useState<AmbientFrame>(() => proportionalFrame(controller.ledCount));
  const total = frame.top + frame.right + frame.bottom + frame.left;
  return (
    <ThemedModal title="Frame" close={close}>
      <View style={styles.form}>
        {sides.map(([side, label], index) => (
          <Stepper
            key={side}
            label={`${label} LEDs`}
            value={frame[side]}
            minimum={0}
            maximum={controller.ledCount}
            change={(count) => setFrame((current) => ({ ...current, [side]: count }))}
            preferredFocus={index === 0}
          />
        ))}
        <OptionStepper
          label="First LED"
          value={frame.corner}
          options={ambientCorners}
          change={(corner) => setFrame((current) => ({ ...current, corner }))}
        />
        <Stepper
          label="Depth"
          value={frame.depth}
          minimum={1}
          maximum={50}
          format={(value) => `${value}%`}
          change={(depth) => setFrame((current) => ({ ...current, depth }))}
        />
        <Check
          label="Clockwise"
          value={frame.clockwise}
          change={(clockwise) => setFrame((current) => ({ ...current, clockwise }))}
        />
        <View style={styles.row}>
          <Button
            title={`Apply ${total} of ${controller.ledCount} LEDs`}
            primary
            disabled={total === 0 || total > controller.ledCount}
            action={() => {
              apply({ ...controller, segments: frameSegments(frame) });
              close();
            }}
          />
        </View>
      </View>
    </ThemedModal>
  );
}
