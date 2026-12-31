import type {
  AmbientController,
  AmbientFlashTimer,
  AmbientReach,
  AmbientStats,
} from "@foxytail/features";
import { useEffect, useEffectEvent, useState } from "react";
import { reachWled, readAmbientStats } from "./desktopAmbient";

const statsInterval = 100;
const reachInterval = 2_000;

const noStats: AmbientStats = {
  captured: 0,
  sent: 0,
  missed: 0,
  captureMs: 0,
  colorsMs: 0,
  latencyMs: 0,
  slowestMs: 0,
  history: [],
  flash: null,
  strips: {},
};

function repeat(work: () => Promise<void>, interval: number, failed: (error: unknown) => void) {
  let timer = 0;
  let stopped = false;
  const next = () => {
    work().then(() => {
      if (!stopped) timer = window.setTimeout(next, interval);
    }, failed);
  };
  next();
  return () => {
    stopped = true;
    clearTimeout(timer);
  };
}

export function useTestStats(
  controllers: AmbientController[],
  timer: AmbientFlashTimer,
  onError: (error: unknown) => void,
) {
  const failed = useEffectEvent(onError);
  const [stats, setStats] = useState(noStats);
  const [measured, setMeasured] = useState<number | null>(null);
  const [reaches, setReaches] = useState<Record<string, AmbientReach | null>>({});
  useEffect(
    () =>
      repeat(
        async () => {
          const next = await readAmbientStats();
          setStats(next);
          setMeasured(timer.read(next.flash));
        },
        statsInterval,
        failed,
      ),
    [timer],
  );
  useEffect(() => {
    const stops = controllers.map(({ id, host }) =>
      repeat(
        async () => {
          const reach = await reachWled(host).catch(() => null);
          setReaches((current) => ({ ...current, [id]: reach }));
        },
        reachInterval,
        failed,
      ),
    );
    return () => stops.forEach((stop) => stop());
  }, [controllers]);
  return { stats, measured, reaches };
}
