import { useState } from "react";
import { Pressable, View, type DimensionValue } from "react-native";
import {
  ambientCell,
  ambientSideColors,
  ambientSpots,
  type AmbientSegment,
  type AmbientSide,
  type AmbientSpot,
} from "@foxytail/features";
import { usePalette } from "../../palette";

const view = { width: 192, height: 126 };
const screen = { x: 16, y: 14, width: 160, height: 90 };
const thickness = 5;
const distance = 4;
const spotTarget = 30;
const panelSides = ["left", "right", "top", "bottom"] as const satisfies readonly AmbientSide[];

const spotPlaces: Record<AmbientSpot, readonly [number, number]> = {
  "top-left": [0, 0],
  top: [0.5, 0],
  "top-right": [1, 0],
  right: [1, 0.5],
  "bottom-right": [1, 1],
  bottom: [0.5, 1],
  "bottom-left": [0, 1],
  left: [0, 0.5],
};

type Box = { x: number; y: number; width: number; height: number };

function place({ x, y, width, height }: Box) {
  const share = (length: number, whole: number): DimensionValue => `${(length / whole) * 100}%`;
  return {
    position: "absolute",
    left: share(x, view.width),
    top: share(y, view.height),
    width: share(width, view.width),
    height: share(height, view.height),
  } as const;
}

function edge(side: AmbientSide, from: number, to: number, inside = 0): Box {
  const reach = thickness + distance - inside;
  if (side === "top" || side === "bottom")
    return {
      x: screen.x + (from / 100) * screen.width,
      y: side === "top" ? screen.y - reach : screen.y + screen.height + reach - thickness,
      width: ((to - from) / 100) * screen.width,
      height: thickness,
    };
  return {
    x: side === "left" ? screen.x - reach : screen.x + screen.width + reach - thickness,
    y: screen.y + (from / 100) * screen.height,
    width: thickness,
    height: ((to - from) / 100) * screen.height,
  };
}

function segmentBoxes({ area }: AmbientSegment) {
  if (area.kind === "edge") return [{ side: area.side, box: edge(area.side, area.from, area.to) }];
  const inside = thickness + distance;
  return panelSides.map((side) => ({ side, box: edge(side, 0, 100, inside) }));
}

function panelStart(segments: AmbientSegment[]): AmbientSpot | null {
  const [segment] = segments;
  if (segment?.area.kind !== "grid") return null;
  const { column, row } = ambientCell({ ...segment, area: segment.area }, 0);
  return `${row === 0 ? "top" : "bottom"}-${column === 0 ? "left" : "right"}`;
}

function spotOffset(spot: AmbientSpot, size: number) {
  const [x, y] = spotPlaces[spot];
  return {
    position: "absolute",
    left: `${((screen.x + x * screen.width) / view.width) * 100}%`,
    top: `${((screen.y + y * screen.height) / view.height) * 100}%`,
    width: size,
    height: size,
    marginLeft: -size / 2,
    marginTop: -size / 2,
    alignItems: "center",
    justifyContent: "center",
  } as const;
}

function SpotMark({ size, color, selected }: { size: number; color: string; selected: boolean }) {
  const palette = usePalette();
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        borderWidth: 2,
        borderColor: color,
        backgroundColor: selected ? "#ff3b30" : palette.surface,
      }}
    />
  );
}

function Spot({
  spot,
  label,
  selected,
  preferredFocus,
  pick,
}: {
  spot: AmbientSpot;
  label: string;
  selected: boolean;
  preferredFocus: boolean;
  pick: (spot: AmbientSpot) => void;
}) {
  const palette = usePalette();
  const [focused, setFocused] = useState(false);
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ checked: selected }}
      hasTVPreferredFocus={preferredFocus}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPress={() => pick(spot)}
      style={spotOffset(spot, spotTarget)}
    >
      <SpotMark
        size={focused ? spotTarget : spotTarget / 2}
        color={focused ? palette.accent : palette.text}
        selected={selected}
      />
    </Pressable>
  );
}

export function StripPicture({
  segments,
  start,
  target,
  pick,
  preferredFocus = false,
}: {
  segments: AmbientSegment[];
  start?: AmbientSpot | null;
  target?: AmbientSpot;
  pick?: (spot: AmbientSpot) => void;
  preferredFocus?: boolean;
}) {
  const palette = usePalette();
  const firstOfPanel = panelStart(segments);
  return (
    <View accessible={false} style={{ width: "100%", aspectRatio: view.width / view.height }}>
      <View
        style={[
          place({ x: 76, y: 104, width: 40, height: 18 }),
          { borderRadius: 3, backgroundColor: palette.hairlineStrong },
        ]}
      />
      <View
        style={[
          place(screen),
          {
            borderRadius: 4,
            borderWidth: 1,
            borderColor: palette.hairlineStrong,
            backgroundColor: palette.field,
          },
        ]}
      />
      {segments.flatMap(segmentBoxes).map(({ side, box }, index) => (
        <View key={index} style={[place(box), { backgroundColor: ambientSideColors[side] }]} />
      ))}
      {pick &&
        ambientSpots.map(({ id, label }) => (
          <Spot
            key={id}
            spot={id}
            label={label}
            selected={start === id}
            preferredFocus={preferredFocus && id === (start ?? "bottom-left")}
            pick={pick}
          />
        ))}
      {firstOfPanel && (
        <View pointerEvents="none" style={spotOffset(firstOfPanel, spotTarget)}>
          <SpotMark size={spotTarget / 2} color={palette.text} selected />
        </View>
      )}
      {target && (
        <View pointerEvents="none" style={spotOffset(target, 22)}>
          <View
            style={{
              width: 22,
              height: 22,
              borderRadius: 11,
              borderWidth: 3,
              borderColor: palette.accent,
              backgroundColor: "#ffffff",
            }}
          />
        </View>
      )}
    </View>
  );
}
