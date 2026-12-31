import {
  ambientFlashInterval,
  ambientSideColors,
  type AmbientPattern,
  type AmbientSide,
} from "@foxytail/features";

type Point = [number, number];

const wheelTurn = 12_000;
const runnerLap = 6_000;
const hues = Array.from({ length: 13 }, (_, step) => step / 12);

export function flashBright(time: number) {
  return Math.floor(time / ambientFlashInterval) % 2 === 1;
}

function runnerPosition(width: number, height: number, time: number): Point {
  let distance = ((time % runnerLap) / runnerLap) * 2 * (width + height);
  if (distance < width) return [distance, 0];
  distance -= width;
  if (distance < height) return [width, distance];
  distance -= height;
  if (distance < width) return [width - distance, height];
  return [0, height - (distance - width)];
}

function drawWheel(context: CanvasRenderingContext2D, width: number, height: number, time: number) {
  const angle = ((time % wheelTurn) / wheelTurn) * Math.PI * 2;
  const gradient = context.createConicGradient(angle, width / 2, height / 2);
  for (const stop of hues) gradient.addColorStop(stop, `hsl(${stop * 360} 100% 50%)`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, width, height);
}

function drawSides(context: CanvasRenderingContext2D, width: number, height: number) {
  const center: Point = [width / 2, height / 2];
  const corners: Record<AmbientSide, [Point, Point]> = {
    top: [
      [0, 0],
      [width, 0],
    ],
    right: [
      [width, 0],
      [width, height],
    ],
    bottom: [
      [width, height],
      [0, height],
    ],
    left: [
      [0, height],
      [0, 0],
    ],
  };
  for (const [side, [from, to]] of Object.entries(corners)) {
    context.fillStyle = ambientSideColors[side as AmbientSide];
    context.beginPath();
    context.moveTo(...center);
    context.lineTo(...from);
    context.lineTo(...to);
    context.fill();
  }
}

function drawRunner(
  context: CanvasRenderingContext2D,
  width: number,
  height: number,
  time: number,
) {
  context.fillStyle = "black";
  context.fillRect(0, 0, width, height);
  const [x, y] = runnerPosition(width, height, time);
  const radius = Math.min(width, height) * 0.32;
  const hue = ((time % runnerLap) / runnerLap) * 360;
  const glow = context.createRadialGradient(x, y, 0, x, y, radius);
  glow.addColorStop(0, `hsl(${hue} 100% 62%)`);
  glow.addColorStop(0.55, `hsl(${hue} 100% 50%)`);
  glow.addColorStop(1, `hsl(${hue} 100% 50% / 0)`);
  context.fillStyle = glow;
  context.fillRect(x - radius, y - radius, radius * 2, radius * 2);
}

export function drawPattern(
  context: CanvasRenderingContext2D,
  pattern: AmbientPattern,
  time: number,
) {
  const { width, height } = context.canvas;
  switch (pattern) {
    case "wheel":
      return drawWheel(context, width, height, time);
    case "sides":
      return drawSides(context, width, height);
    case "runner":
      return drawRunner(context, width, height, time);
    case "flash":
    case "white":
      context.fillStyle = pattern === "white" || flashBright(time) ? "white" : "black";
      context.fillRect(0, 0, width, height);
  }
}
