import type { AmbientFlashTimer, AmbientPattern } from "@foxytail/features";
import { useEffect, useRef } from "react";
import { drawPattern, flashBright } from "./testPatterns";

export function PatternCanvas({
  pattern,
  timer,
}: {
  pattern: AmbientPattern;
  timer: AmbientFlashTimer;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const element = canvas.current!;
    const context = element.getContext("2d", {
      alpha: false,
      desynchronized: true,
    })!;
    let frame = 0;
    let bright: boolean | null = null;
    let painted = false;
    const draw = (time: number) => {
      frame = requestAnimationFrame(draw);
      const moving = pattern === "wheel" || pattern === "runner";
      const flashed = pattern === "flash" && flashBright(time) !== bright;
      if (painted && !moving && !flashed) return;
      painted = true;
      drawPattern(context, pattern, time);
      if (!flashed) return;
      bright = flashBright(time);
      timer.show(bright, performance.timeOrigin + time);
    };
    const fit = () => {
      element.width = element.clientWidth;
      element.height = element.clientHeight;
      painted = false;
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    frame = requestAnimationFrame(draw);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [pattern, timer]);
  return <canvas ref={canvas} aria-hidden="true" />;
}
