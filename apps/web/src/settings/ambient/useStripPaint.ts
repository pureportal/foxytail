import type { AmbientRun } from "@foxytail/features";
import { useEffect } from "react";
import { paintLeds } from "./desktopAmbient";

const movingInterval = 40;
const steadyInterval = 10_000;

export function useStripPaint(
  controllerId: string,
  runs: (time: number) => AmbientRun[],
  moving = false,
) {
  useEffect(() => {
    const paint = () => paintLeds(controllerId, runs(performance.now()));
    paint();
    const timer = setInterval(paint, moving ? movingInterval : steadyInterval);
    return () => clearInterval(timer);
  }, [controllerId, runs, moving]);
  useEffect(() => () => paintLeds(controllerId, []), [controllerId]);
}
