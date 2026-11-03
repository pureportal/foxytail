import { contrastRatio, defaultTheme, type Theme } from "./theme.ts";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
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
    value.version !== 1 ||
    typeof value.name !== "string" ||
    !value.name.trim() ||
    value.name.length > 60 ||
    [...value.name].some((character) => character.charCodeAt(0) < 32) ||
    typeof value.mode !== "string" ||
    !["dark", "light"].includes(value.mode) ||
    !record(value.colors) ||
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
  const choices = {
    navigation: ["sidebar", "top"],
    density: ["comfortable", "compact"],
    posters: ["small", "medium", "large"],
    corners: ["soft", "square"],
    motion: ["system", "reduced"],
  };
  for (const [key, allowed] of Object.entries(choices)) {
    if (typeof value.layout[key] !== "string" || !allowed.includes(value.layout[key]))
      throw new Error(`Invalid ${key} option. Choose a supported value.`);
  }
  if (typeof value.layout.backdrops !== "boolean")
    throw new Error("Invalid backdrops option. Use true or false.");
  for (const background of ["background", "surface", "raised"] as const) {
    for (const foreground of ["text", "muted", "accent", "danger", "success", "warning"] as const) {
      if (contrastRatio(colors[foreground], colors[background]) < 4.5)
        throw new Error(
          `${foreground} needs more contrast against ${background}. Adjust the colors and try again.`,
        );
    }
  }
  return {
    version: 1,
    name: value.name.trim(),
    mode: value.mode as Theme["mode"],
    colors,
    layout: {
      navigation: value.layout.navigation as Theme["layout"]["navigation"],
      density: value.layout.density as Theme["layout"]["density"],
      posters: value.layout.posters as Theme["layout"]["posters"],
      corners: value.layout.corners as Theme["layout"]["corners"],
      motion: value.layout.motion as Theme["layout"]["motion"],
      backdrops: value.layout.backdrops,
    },
  };
}

export function serializeTheme(theme: Theme) {
  return JSON.stringify(parseTheme(JSON.stringify(theme)), null, 2);
}
