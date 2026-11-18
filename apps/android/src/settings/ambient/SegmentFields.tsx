import {
  ambientSides,
  placeSegment,
  type AmbientController,
  type AmbientSegment,
  type AmbientSide,
} from "@foxytail/features";
import { View } from "react-native";
import { Choice } from "../../Choice";
import { Button, Check, useStyles } from "../../controls";
import { NumberField, PercentStepper } from "./NumberInputs";

const placements: { id: AmbientSide | "grid"; label: string }[] = [
  ...ambientSides,
  { id: "grid", label: "Grid" },
];

export function SegmentFields({
  controller,
  segment,
  change,
  remove,
}: {
  controller: AmbientController;
  segment: AmbientSegment;
  change: (segment: AmbientSegment) => void;
  remove: () => void;
}) {
  const styles = useStyles();
  const area = segment.area;
  return (
    <View style={styles.form}>
      <View style={styles.row}>
        <Choice
          label="Area"
          value={area.kind === "grid" ? "grid" : area.side}
          options={placements}
          change={(placement) => change(placeSegment(segment, placement))}
        />
        <Check
          label="Reverse"
          value={segment.reversed}
          change={(reversed) => change({ ...segment, reversed })}
        />
      </View>
      <View style={[styles.row, { gap: 12 }]}>
        <NumberField
          label="First LED"
          value={segment.start + 1}
          minimum={1}
          maximum={controller.ledCount}
          change={(first) => change({ ...segment, start: first - 1 })}
        />
        {area.kind === "edge" ? (
          <NumberField
            label="LEDs"
            value={segment.count}
            minimum={1}
            maximum={controller.ledCount}
            change={(count) => change({ ...segment, count })}
          />
        ) : (
          <>
            <NumberField
              label="Columns"
              value={area.columns}
              minimum={1}
              maximum={256}
              change={(columns) =>
                change({ ...segment, count: columns * area.rows, area: { ...area, columns } })
              }
            />
            <NumberField
              label="Rows"
              value={area.rows}
              minimum={1}
              maximum={256}
              change={(rows) =>
                change({ ...segment, count: area.columns * rows, area: { ...area, rows } })
              }
            />
          </>
        )}
      </View>
      {area.kind === "edge" ? (
        <View style={[styles.row, { gap: 16 }]}>
          <PercentStepper
            label="From"
            value={area.from}
            minimum={0}
            maximum={area.to - 1}
            change={(from) => change({ ...segment, area: { ...area, from } })}
          />
          <PercentStepper
            label="To"
            value={area.to}
            minimum={area.from + 1}
            maximum={100}
            change={(to) => change({ ...segment, area: { ...area, to } })}
          />
          <PercentStepper
            label="Depth"
            value={area.depth}
            minimum={1}
            maximum={50}
            change={(depth) => change({ ...segment, area: { ...area, depth } })}
          />
        </View>
      ) : (
        <>
          <View style={[styles.row, { gap: 16 }]}>
            <PercentStepper
              label="Left"
              value={area.x}
              minimum={0}
              maximum={100 - area.width}
              change={(x) => change({ ...segment, area: { ...area, x } })}
            />
            <PercentStepper
              label="Top"
              value={area.y}
              minimum={0}
              maximum={100 - area.height}
              change={(y) => change({ ...segment, area: { ...area, y } })}
            />
            <PercentStepper
              label="Width"
              value={area.width}
              minimum={1}
              maximum={100 - area.x}
              change={(width) => change({ ...segment, area: { ...area, width } })}
            />
            <PercentStepper
              label="Height"
              value={area.height}
              minimum={1}
              maximum={100 - area.y}
              change={(height) => change({ ...segment, area: { ...area, height } })}
            />
          </View>
          <Check
            label="Serpentine"
            value={area.serpentine}
            change={(serpentine) => change({ ...segment, area: { ...area, serpentine } })}
          />
        </>
      )}
      <View style={styles.row}>
        <Button title="Remove segment" icon="trash" destructive action={remove} />
      </View>
    </View>
  );
}
