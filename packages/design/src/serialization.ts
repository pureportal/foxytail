import {
  contrastIssues,
  posterRatings,
  defaultTheme,
  themeRanges,
  type FontFamily,
  type Range,
  type Theme,
} from "./theme.ts";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function choice<T extends string>(value: unknown, allowed: readonly T[], label: string): T {
  if (typeof value !== "string" || !allowed.includes(value as T))
    throw new Error(`Invalid ${label} option. Choose a supported value.`);
  return value as T;
}

function amount(value: unknown, { min, max, step }: Range, label: string) {
  if (
    typeof value !== "number" ||
    !Number.isInteger(value) ||
    value < min ||
    value > max ||
    (value - min) % step !== 0
  )
    throw new Error(`Invalid ${label}. Use a value from ${min} to ${max}.`);
  return value;
}

export function parseTheme(source: string): Theme {
  if (source.length > 16384) throw new Error("Theme is too large. Use a file under 16 KB.");
  let value: unknown;
  try {
    value = JSON.parse(source);
  } catch {
    throw new Error("Invalid JSON. Check the theme file and try again.");
  }
  if (
    !record(value) ||
    value.version !== 2 ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.length > 60 ||
    [...value.name].some((character) => character.charCodeAt(0) < 32) ||
    typeof value.mode !== "string" ||
    !["dark", "light"].includes(value.mode) ||
    !record(value.colors) ||
    !record(value.typography) ||
    !record(value.layout)
  )
    throw new Error("Invalid theme. Import a Foxytail theme file.");
  const colors = {} as Theme["colors"];
  for (const key of Object.keys(defaultTheme.colors) as (keyof Theme["colors"])[]) {
    const color = value.colors[key];
    if (typeof color !== "string" || !/^#[0-9a-f]{6}$/i.test(color))
      throw new Error(`Invalid ${key} color. Use a six-digit hex color.`);
    colors[key] = color.toLowerCase();
  }
  const issue = contrastIssues(colors)[0];
  if (issue)
    throw new Error(
      `${issue.foreground} needs more contrast against ${issue.background}. Adjust the colors and try again.`,
    );
  const { typography, layout } = value;
  if (typeof layout.backdrops !== "boolean")
    throw new Error("Invalid backdrops option. Use true or false.");
  return {
    version: 2,
    name: value.name.trim(),
    mode: value.mode as Theme["mode"],
    colors,
    typography: {
      scale: amount(typography.scale, themeRanges.scale, "text size"),
      family: choice<FontFamily>(typography.family, ["sans", "serif"], "font"),
    },
    layout: {
      navigation: choice(layout.navigation, ["sidebar", "top"] as const, "navigation"),
      spacing: amount(layout.spacing, themeRanges.spacing, "spacing"),
      radius: amount(layout.radius, themeRanges.radius, "corner radius"),
      posterWidth: amount(layout.posterWidth, themeRanges.posterWidth, "poster width"),
      backdrops: layout.backdrops,
      rating: choice(layout.rating, posterRatings, "poster rating"),
      motion: choice(layout.motion, ["system", "reduced"] as const, "motion"),
    },
  };
}

export function serializeTheme(theme: Theme) {
  return JSON.stringify(parseTheme(JSON.stringify(theme)), null, 2);
}
