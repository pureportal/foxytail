import { useCallback, useEffect, useState } from "react";
import { Platform, ToastAndroid } from "react-native";
import Media from "../specs/NativeMedia";

export type ReaderTheme = "light" | "sepia" | "dark" | "black";
export type ReaderFont = "serif" | "sans";
export type ReaderMargins = "narrow" | "normal" | "wide";

export type ReaderPreferences = {
  theme: ReaderTheme;
  font: ReaderFont;
  size: number;
  spacing: number;
  margins: ReaderMargins;
  justify: boolean;
  direction: "auto" | "rtl" | "ltr";
};

export const readerThemes: Record<
  ReaderTheme,
  { label: string; background: string; color: string; muted: string; selection: string }
> = {
  light: {
    label: "Light",
    background: "#fbfaf7",
    color: "#1f1d1a",
    muted: "#7a746b",
    selection: "#f9c99a",
  },
  sepia: {
    label: "Sepia",
    background: "#f3ead6",
    color: "#43341f",
    muted: "#8a7656",
    selection: "#e8b98a",
  },
  dark: {
    label: "Dark",
    background: "#1d1d20",
    color: "#e3ded5",
    muted: "#8d8980",
    selection: "#7a4a24",
  },
  black: {
    label: "Black",
    background: "#000000",
    color: "#c9c9c9",
    muted: "#77736d",
    selection: "#5e3a1c",
  },
};

export const readerSizes = { minimum: 12, maximum: 32 };
export const readerSpacings = [1.25, 1.5, 1.75, 2] as const;

export const readerMargins: Record<ReaderMargins, { label: string; phone: number; tv: number }> = {
  narrow: { label: "Narrow", phone: 14, tv: 40 },
  normal: { label: "Normal", phone: 24, tv: 96 },
  wide: { label: "Wide", phone: 40, tv: 180 },
};

const defaults: ReaderPreferences = {
  theme: Platform.isTV ? "dark" : "light",
  font: "serif",
  size: Platform.isTV ? 20 : 17,
  spacing: 1.5,
  margins: "normal",
  justify: true,
  direction: "auto",
};

function one<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return options.includes(value as T) ? (value as T) : fallback;
}

function parse(value: string | null): ReaderPreferences {
  let stored: Record<string, unknown> = {};
  try {
    stored = value ? (JSON.parse(value) as Record<string, unknown>) : {};
  } catch {
    stored = {};
  }
  const size = typeof stored.size === "number" ? Math.round(stored.size) : defaults.size;
  return {
    theme: one(stored.theme, ["light", "sepia", "dark", "black"], defaults.theme),
    font: one(stored.font, ["serif", "sans"], defaults.font),
    size: Math.min(readerSizes.maximum, Math.max(readerSizes.minimum, size)),
    spacing: readerSpacings.find((spacing) => spacing === stored.spacing) ?? defaults.spacing,
    margins: one(stored.margins, ["narrow", "normal", "wide"], defaults.margins),
    justify: typeof stored.justify === "boolean" ? stored.justify : defaults.justify,
    direction: one(stored.direction, ["auto", "rtl", "ltr"], defaults.direction),
  };
}

export function useReaderPreferences() {
  const [preferences, setPreferences] = useState<ReaderPreferences | null>(null);
  useEffect(() => {
    let active = true;
    Media.readerPreferences().then(
      (value) => active && setPreferences(parse(value)),
      () => active && setPreferences(defaults),
    );
    return () => {
      active = false;
    };
  }, []);
  const update = useCallback(
    (change: Partial<ReaderPreferences>) => {
      const next = { ...(preferences ?? defaults), ...change };
      setPreferences(next);
      Media.saveReaderPreferences(JSON.stringify(next)).catch((error: unknown) =>
        ToastAndroid.show(
          error instanceof Error ? error.message : String(error),
          ToastAndroid.SHORT,
        ),
      );
    },
    [preferences],
  );
  return [preferences, update] as const;
}
