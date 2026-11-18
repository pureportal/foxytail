import { accentText, themeSurfaces, type Theme } from "@foxytail/design";
import { useTheme } from "./ThemeProvider";

function alpha(color: string, opacity: number) {
  return `${color}${Math.round(opacity * 255)
    .toString(16)
    .padStart(2, "0")}`;
}

function createPalette(theme: Theme) {
  const { colors } = theme;
  const surfaces = themeSurfaces(colors);
  return {
    ...colors,
    onAccent: accentText(colors.accent),
    accentSoft: surfaces["accent-soft"],
    surfaceHover: surfaces["surface-hover"],
    hairline: alpha(colors.text, 0.08),
    hairlineStrong: alpha(colors.text, 0.14),
    control: alpha(colors.raised, 0.62),
    field: alpha(colors.raised, 0.7),
    glass: alpha(colors.surface, 0.72),
    glassStrong: alpha(colors.surface, 0.88),
    glassBorder: alpha(colors.text, 0.1),
    accentTint: alpha(colors.accent, 0.14),
    accentBorder: alpha(colors.accent, 0.42),
    accentGlow: alpha(colors.accent, 0.38),
    haze: alpha(colors.background, 0.2),
    scrim: alpha(colors.background, 0.64),
    shade: alpha(colors.background, 0.92),
    clear: alpha(colors.background, 0),
    ambient: [
      `radial-gradient(circle at 12% 0%, ${alpha(colors.accent, 0.09)}, ${alpha(colors.accent, 0)} 60%)`,
      `radial-gradient(circle at 100% 0%, ${alpha(colors.raised, 0.6)}, ${alpha(colors.raised, 0)} 55%)`,
    ].join(", "),
  };
}

export type Palette = ReturnType<typeof createPalette>;

const palettes = new WeakMap<Theme, Palette>();

export function themePalette(theme: Theme) {
  let palette = palettes.get(theme);
  if (!palette) {
    palette = createPalette(theme);
    palettes.set(theme, palette);
  }
  return palette;
}

export function usePalette() {
  return themePalette(useTheme().theme);
}
