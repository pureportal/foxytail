import { useState } from "react";
import { View } from "react-native";
import {
  ambientCorners,
  frameSegments,
  proportionalFrame,
  type AmbientController,
  type AmbientFrame,
} from "@foxytail/features";
import { Choice } from "../../Choice";
import { Button, Check, useStyles } from "../../controls";
import { ThemedModal } from "../../ThemedModal";
import { NumberField, PercentStepper } from "./NumberInputs";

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
        <View style={[styles.row, { gap: 12 }]}>
          {sides.map(([side, label]) => (
            <NumberField
              key={side}
              label={label}
              value={frame[side]}
              minimum={0}
              maximum={controller.ledCount}
              change={(count) => setFrame({ ...frame, [side]: count })}
            />
          ))}
        </View>
        <View style={styles.row}>
          <Choice
            label="First LED"
            value={frame.corner}
            options={ambientCorners}
            change={(corner) => setFrame({ ...frame, corner })}
          />
          <Check
            label="Clockwise"
            value={frame.clockwise}
            change={(clockwise) => setFrame({ ...frame, clockwise })}
          />
        </View>
        <PercentStepper
          label="Depth"
          value={frame.depth}
          minimum={1}
          maximum={50}
          change={(depth) => setFrame({ ...frame, depth })}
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
