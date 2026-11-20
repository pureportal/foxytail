import {
  ambientSides,
  placeSegment,
  type AmbientController,
  type AmbientSegment,
  type AmbientSide,
} from "@foxytail/features";
import { View } from "react-native";
import { Check, useStyles } from "../../controls";
import { OptionStepper, Stepper } from "../../Stepper";

const placements: { id: AmbientSide | "grid"; label: string }[] = [
  ...ambientSides,
  { id: "grid", label: "Grid" },
];

const percent = (value: number) => `${value}%`;

export function SegmentFields({
  controller,
  segment,
  change,
  preferredFocus,
}: {
  controller: AmbientController;
  segment: AmbientSegment;
  change: (segment: AmbientSegment) => void;
  preferredFocus: boolean;
}) {
  const styles = useStyles();
  const area = segment.area;
  return (
    <View style={styles.form}>
      <OptionStepper
        label="Area"
        value={area.kind === "grid" ? "grid" : area.side}
        options={placements}
        change={(placement) => change(placeSegment(segment, placement))}
        preferredFocus={preferredFocus}
      />
      <Stepper
        label="First LED"
        value={segment.start + 1}
        minimum={1}
        maximum={controller.ledCount}
        change={(first) => change({ ...segment, start: first - 1 })}
      />
      {area.kind === "edge" ? (
        <>
          <Stepper
            label="LEDs"
            value={segment.count}
            minimum={1}
            maximum={controller.ledCount}
            change={(count) => change({ ...segment, count })}
          />
          <Stepper
            label="From"
            value={area.from}
            minimum={0}
            maximum={area.to - 1}
            format={percent}
            change={(from) => change({ ...segment, area: { ...area, from } })}
          />
          <Stepper
            label="To"
            value={area.to}
            minimum={area.from + 1}
            maximum={100}
            format={percent}
            change={(to) => change({ ...segment, area: { ...area, to } })}
          />
          <Stepper
            label="Depth"
            value={area.depth}
            minimum={1}
            maximum={50}
            format={percent}
            change={(depth) => change({ ...segment, area: { ...area, depth } })}
          />
        </>
      ) : (
        <>
          <Stepper
            label="Columns"
            value={area.columns}
            minimum={1}
            maximum={256}
            change={(columns) =>
              change({ ...segment, count: columns * area.rows, area: { ...area, columns } })
            }
          />
          <Stepper
            label="Rows"
            value={area.rows}
            minimum={1}
            maximum={256}
            change={(rows) =>
              change({ ...segment, count: area.columns * rows, area: { ...area, rows } })
            }
          />
          <Stepper
            label="Left"
            value={area.x}
            minimum={0}
            maximum={100 - area.width}
            format={percent}
            change={(x) => change({ ...segment, area: { ...area, x } })}
          />
          <Stepper
            label="Top"
            value={area.y}
            minimum={0}
            maximum={100 - area.height}
            format={percent}
            change={(y) => change({ ...segment, area: { ...area, y } })}
          />
          <Stepper
            label="Width"
            value={area.width}
            minimum={1}
            maximum={100 - area.x}
            format={percent}
            change={(width) => change({ ...segment, area: { ...area, width } })}
          />
          <Stepper
            label="Height"
            value={area.height}
            minimum={1}
            maximum={100 - area.y}
            format={percent}
            change={(height) => change({ ...segment, area: { ...area, height } })}
          />
          <Check
            label="Serpentine"
            value={area.serpentine}
            change={(serpentine) => change({ ...segment, area: { ...area, serpentine } })}
          />
        </>
      )}
      <Check
        label="Reverse"
        value={segment.reversed}
        change={(reversed) => change({ ...segment, reversed })}
      />
    </View>
  );
}
