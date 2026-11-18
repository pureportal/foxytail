import {
  ambientSides,
  placeSegment,
  type AmbientController,
  type AmbientSegment,
  type AmbientSide,
} from "@foxytail/features";
import { Icon } from "../../Icon";
import { NumberInput } from "./NumberInput";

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
  const area = segment.area;
  return (
    <div className="ambient-fields">
      <fieldset className="chips">
        <legend>Area</legend>
        <div>
          {placements.map((placement) => (
            <label key={placement.id} className="chip">
              <input
                type="radio"
                name="ambient-area"
                checked={(area.kind === "grid" ? "grid" : area.side) === placement.id}
                onChange={() => change(placeSegment(segment, placement.id))}
              />
              <span>{placement.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="ambient-field-row">
        <NumberInput
          label="First LED"
          value={segment.start + 1}
          minimum={1}
          maximum={controller.ledCount}
          change={(first) => change({ ...segment, start: first - 1 })}
        />
        {area.kind === "edge" ? (
          <NumberInput
            label="LEDs"
            value={segment.count}
            minimum={1}
            maximum={controller.ledCount}
            change={(count) => change({ ...segment, count })}
          />
        ) : (
          <>
            <NumberInput
              label="Columns"
              value={area.columns}
              minimum={1}
              maximum={256}
              change={(columns) =>
                change({ ...segment, count: columns * area.rows, area: { ...area, columns } })
              }
            />
            <NumberInput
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
      </div>
      {area.kind === "edge" ? (
        <div className="ambient-field-row">
          <NumberInput
            label="From"
            unit="%"
            value={area.from}
            minimum={0}
            maximum={area.to - 1}
            change={(from) => change({ ...segment, area: { ...area, from } })}
          />
          <NumberInput
            label="To"
            unit="%"
            value={area.to}
            minimum={area.from + 1}
            maximum={100}
            change={(to) => change({ ...segment, area: { ...area, to } })}
          />
          <NumberInput
            label="Depth"
            unit="%"
            value={area.depth}
            minimum={1}
            maximum={50}
            change={(depth) => change({ ...segment, area: { ...area, depth } })}
          />
        </div>
      ) : (
        <div className="ambient-field-row">
          <NumberInput
            label="Left"
            unit="%"
            value={area.x}
            minimum={0}
            maximum={100 - area.width}
            change={(x) => change({ ...segment, area: { ...area, x } })}
          />
          <NumberInput
            label="Top"
            unit="%"
            value={area.y}
            minimum={0}
            maximum={100 - area.height}
            change={(y) => change({ ...segment, area: { ...area, y } })}
          />
          <NumberInput
            label="Width"
            unit="%"
            value={area.width}
            minimum={1}
            maximum={100 - area.x}
            change={(width) => change({ ...segment, area: { ...area, width } })}
          />
          <NumberInput
            label="Height"
            unit="%"
            value={area.height}
            minimum={1}
            maximum={100 - area.y}
            change={(height) => change({ ...segment, area: { ...area, height } })}
          />
        </div>
      )}
      <div className="row">
        <label>
          <input
            type="checkbox"
            checked={segment.reversed}
            onChange={(event) => change({ ...segment, reversed: event.target.checked })}
          />
          Reverse
        </label>
        {area.kind === "grid" && (
          <label>
            <input
              type="checkbox"
              checked={area.serpentine}
              onChange={(event) =>
                change({ ...segment, area: { ...area, serpentine: event.target.checked } })
              }
            />
            Serpentine
          </label>
        )}
        <button type="button" className="danger" onClick={remove}>
          <Icon name="trash" />
          Remove segment
        </button>
      </div>
    </div>
  );
}
