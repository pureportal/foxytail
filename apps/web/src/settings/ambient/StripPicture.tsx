import {
  ambientCell,
  ambientCellSide,
  ambientSideColors,
  ambientSpots,
  type AmbientSegment,
  type AmbientSpot,
} from "@foxytail/features";
import type { CSSProperties } from "react";
import "./strip-picture.css";

const view = { width: 192, height: 126 };
const screen = { x: 16, y: 14, width: 160, height: 90 };
const thickness = 5;
const distance = 4;

const spotPlaces: Record<AmbientSpot, [number, number]> = {
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  right: [1, 0.5],
  "bottom-right": [1, 1],
  bottom: [0.5, 1],
  "bottom-left": [0, 1],
  left: [0, 0.5],
};

type Light = {
  x: number;
  y: number;
  width: number;
  height: number;
  color: string | null;
};

function segmentLights(segment: AmbientSegment): Light[] {
  const { area, count, reversed } = segment;
  return Array.from({ length: count }, (_, led) => {
    if (area.kind === "grid") {
      const { column, row } = ambientCell({ ...segment, area }, led);
      const side = ambientCellSide(area, column, row);
      const width = screen.width / area.columns;
      const height = screen.height / area.rows;
      return {
        x: screen.x + column * width,
        y: screen.y + row * height,
        width,
        height,
        color: side && ambientSideColors[side],
      };
    }
    const share = (area.to - area.from) / 100 / count;
    const along = area.from / 100 + (reversed ? count - 1 - led : led) * share;
    const color = ambientSideColors[area.side];
    if (area.side === "top" || area.side === "bottom")
      return {
        x: screen.x + along * screen.width,
        y:
          area.side === "top"
            ? screen.y - distance - thickness
            : screen.y + screen.height + distance,
        width: share * screen.width,
        height: thickness,
        color,
      };
    return {
      x:
        area.side === "left" ? screen.x - distance - thickness : screen.x + screen.width + distance,
      y: screen.y + along * screen.height,
      width: thickness,
      height: share * screen.height,
      color,
    };
  });
}

function place(spot: AmbientSpot): CSSProperties {
  const [x, y] = spotPlaces[spot];
  return {
    left: `${((screen.x + x * screen.width) / view.width) * 100}%`,
    top: `${((screen.y + y * screen.height) / view.height) * 100}%`,
  };
}

export function StripPicture({
  segments,
  start,
  target,
  pick,
}: {
  segments: AmbientSegment[];
  start?: AmbientSpot | null;
  target?: AmbientSpot;
  pick?: (spot: AmbientSpot) => void;
}) {
  const lights = segments.flatMap(segmentLights);
  const first = lights[0];
  return (
    <div className="strip-picture">
      <svg viewBox={`0 0 ${view.width} ${view.height}`} aria-hidden="true">
        <rect className="strip-stand" x="76" y="104" width="40" height="18" rx="2" />
        <rect className="strip-screen" {...screen} rx="3" />
        {lights.map((light, led) => (
          <rect
            key={led}
            className="strip-light"
            x={light.x}
            y={light.y}
            width={light.width}
            height={light.height}
            style={light.color ? { fill: light.color } : undefined}
          />
        ))}
        {first && !pick && (
          <circle
            className="strip-first"
            cx={first.x + first.width / 2}
            cy={first.y + first.height / 2}
            r="4"
          />
        )}
      </svg>
      {pick &&
        ambientSpots.map((spot) => (
          <button
            key={spot.id}
            type="button"
            className="strip-spot"
            style={place(spot.id)}
            aria-label={spot.label}
            aria-pressed={start === spot.id}
            onClick={() => pick(spot.id)}
          />
        ))}
      {target && <span className="strip-target" style={place(target)} />}
    </div>
  );
}
