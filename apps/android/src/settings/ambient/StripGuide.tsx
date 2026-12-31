import { useMemo, useState } from "react";
import { View } from "react-native";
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
} from "@foxytail/features";
import { ActionRow, Button, useStyles } from "../../controls";
import { Stepper } from "../../Stepper";
import { ThemedModal } from "../../ThemedModal";
import { StripPicture } from "./StripPicture";
import { useStripPaint } from "./useStripPaint";

export function StripGuide({
  controller,
  finish,
  close,
}: {
  controller: AmbientController;
  finish: (segments: AmbientSegment[]) => void;
  close: () => void;
}) {
  const styles = useStyles();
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
  const back = () => (step.kind === "start" ? close() : advance(guideBack(guide)));
  const placeCorner = () => advance({ ...guide, corners: [...guide.corners, led] });
  return (
    <ThemedModal title={guideQuestion(step)} close={back}>
      <View style={{ alignSelf: "center", width: "100%", maxWidth: 380 }}>
        <StripPicture
          key={step.kind === "start" ? "pick" : "show"}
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
          preferredFocus
        />
      </View>
      <View style={{ minHeight: 48, justifyContent: "center" }}>
        {step.kind === "direction" && (
          <View style={[styles.row, { justifyContent: "center" }]}>
            {[true, false].map((clockwise) => (
              <Button
                key={String(clockwise)}
                title={ambientHeading(guide.start!, clockwise)}
                preferredFocus={clockwise}
                action={() => advance({ ...guide, clockwise })}
              />
            ))}
          </View>
        )}
        {step.kind === "corner" && (
          <Stepper
            key={step.corner}
            label="LED"
            value={led}
            minimum={(guide.corners.at(-1) ?? 0) + 1}
            maximum={controller.ledCount}
            change={setMoved}
            immediate
            submit={placeCorner}
            preferredFocus
          />
        )}
      </View>
      <ActionRow key={step.kind === "corner" ? step.corner : step.kind}>
        {step.kind === "corner" && <Button title="Next" primary action={placeCorner} />}
        {step.kind === "check" && (
          <Button
            title="Done"
            primary
            preferredFocus
            action={() => finish(frameSegments(step.frame))}
          />
        )}
        <Button title={step.kind === "start" ? "Cancel" : "Back"} action={back} />
      </ActionRow>
    </ThemedModal>
  );
}
