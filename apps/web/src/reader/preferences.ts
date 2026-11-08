import { useCallback, useState } from "react";

export type ReaderTheme = "light" | "sepia" | "dark" | "black";
export type ReaderFont = "publisher" | "serif" | "sans";
export type ReaderMargins = "narrow" | "normal" | "wide";
export type ReaderFlow = "paginated" | "scrolled";
export type PageFit = "screen" | "width";
export type PageSpread = "auto" | "single" | "double";
export type PageLayout = "pages" | "strip";

export type ReaderPreferences = {
  theme: ReaderTheme;
  font: ReaderFont;
  size: number;
  spacing: number;
  margins: ReaderMargins;
  flow: ReaderFlow;
  justify: boolean;
  fit: PageFit;
  spread: PageSpread;
  layout: PageLayout;
  zoom: number;
};

export const defaultReaderPreferences: ReaderPreferences = {
  theme: "light",
  font: "publisher",
  size: 100,
  spacing: 1.5,
  margins: "normal",
  flow: "paginated",
  justify: true,
  fit: "screen",
  spread: "auto",
  layout: "pages",
  zoom: 1,
};

const key = "foxytail.reader";
const directionKey = "foxytail.reader.direction";

function one<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

function number(value: unknown, minimum: number, maximum: number, fallback: number) {
  return typeof value === "number" && value >= minimum && value <= maximum ? value : fallback;
}

function load(): ReaderPreferences {
  let stored: Record<string, unknown> = {};
  try {
    stored = JSON.parse(localStorage.getItem(key) ?? "{}") as Record<string, unknown>;
  } catch {
    stored = {};
  }
  const base = defaultReaderPreferences;
  return {
    theme: one(stored.theme, ["light", "sepia", "dark", "black"], base.theme),
    font: one(stored.font, ["publisher", "serif", "sans"], base.font),
    size: number(stored.size, 70, 220, base.size),
    spacing: number(stored.spacing, 1.1, 2.2, base.spacing),
    margins: one(stored.margins, ["narrow", "normal", "wide"], base.margins),
    flow: one(stored.flow, ["paginated", "scrolled"], base.flow),
    justify: typeof stored.justify === "boolean" ? stored.justify : base.justify,
    fit: one(stored.fit, ["screen", "width"], base.fit),
    spread: one(stored.spread, ["auto", "single", "double"], base.spread),
    layout: one(stored.layout, ["pages", "strip"], base.layout),
    zoom: number(stored.zoom, 0.5, 4, base.zoom),
  };
}

export function useReaderPreferences() {
  const [preferences, setPreferences] = useState(load);
  const update = useCallback((change: Partial<ReaderPreferences>) => {
    setPreferences((current) => {
      const next = { ...current, ...change };
      localStorage.setItem(key, JSON.stringify(next));
      return next;
    });
  }, []);
  return [preferences, update] as const;
}

function directions(): Record<string, "rtl" | "ltr"> {
  try {
    const stored = JSON.parse(localStorage.getItem(directionKey) ?? "{}") as unknown;
    return stored && typeof stored === "object" ? (stored as Record<string, "rtl" | "ltr">) : {};
  } catch {
    return {};
  }
}

export function useReadingDirection(book: string, rightToLeft: boolean) {
  const [direction, setDirection] = useState<"rtl" | "ltr">(
    () => directions()[book] ?? (rightToLeft ? "rtl" : "ltr"),
  );
  const change = useCallback(
    (next: "rtl" | "ltr") => {
      const stored = Object.entries({ ...directions(), [book]: next }).slice(-200);
      localStorage.setItem(directionKey, JSON.stringify(Object.fromEntries(stored)));
      setDirection(next);
    },
    [book],
  );
  return [direction, change] as const;
}
