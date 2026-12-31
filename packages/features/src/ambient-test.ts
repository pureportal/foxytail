export type AmbientPattern = "wheel" | "sides" | "runner" | "flash" | "white";

export type AmbientStats = {
  captured: number;
  sent: number;
  missed: number;
  captureMs: number;
  colorsMs: number;
  latencyMs: number;
  slowestMs: number;
  history: number[];
  flash: { bright: boolean; seenAt: number; sentAt: number } | null;
  strips: Record<string, number[]>;
};

export type AmbientReach = {
  roundTripMs: number;
  refreshRate: number | null;
  signal: number | null;
  receiving: boolean;
};

export type AmbientDelayPart = { label: string; milliseconds: number };

export const ambientPatterns: { id: AmbientPattern; label: string }[] = [
  { id: "wheel", label: "Colors" },
  { id: "sides", label: "Sides" },
  { id: "runner", label: "Runner" },
  { id: "flash", label: "Flash" },
  { id: "white", label: "White" },
];

export const ambientFlashInterval = 900;

const ledMicroseconds = 30;
const flashLimit = 700;
const flashSamples = 5;

export function ambientDelayParts(
  stats: AmbientStats,
  reach: AmbientReach | null,
  ledCount: number,
): AmbientDelayPart[] {
  return [
    {
      label: "Picture",
      milliseconds: Math.max(0, stats.latencyMs - stats.colorsMs),
    },
    { label: "Colors", milliseconds: stats.colorsMs },
    { label: "Network", milliseconds: (reach?.roundTripMs ?? 0) / 2 },
    { label: "LEDs", milliseconds: (ledCount * ledMicroseconds) / 1000 },
  ];
}

export function ambientDelayTotal(parts: AmbientDelayPart[]) {
  return parts.reduce((sum, part) => sum + part.milliseconds, 0);
}

export class AmbientFlashTimer {
  private shown: { bright: boolean; at: number } | null = null;
  private counted = 0;
  private samples: number[] = [];

  show(bright: boolean, at: number) {
    this.shown = { bright, at };
  }

  read(flash: AmbientStats["flash"]) {
    if (flash && this.shown?.bright === flash.bright && flash.sentAt !== this.counted) {
      const delay = flash.sentAt - this.shown.at;
      if (delay >= 0 && delay <= flashLimit) {
        this.counted = flash.sentAt;
        this.samples = [...this.samples, delay].slice(-flashSamples);
      }
    }
    return this.delay;
  }

  get delay() {
    if (!this.samples.length) return null;
    const sorted = [...this.samples].sort((left, right) => left - right);
    return sorted[Math.floor(sorted.length / 2)]!;
  }
}
