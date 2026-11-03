import { accentText, contrastRatio, type Palette } from "@foxytail/design";

function tintedSurface(background: string, tint: string, amount: number, foregrounds: string[]) {
  for (let percentage = amount; percentage >= 0; percentage--) {
    const ratio = percentage / 100;
    const mixed = `#${[1, 3, 5]
      .map((offset) =>
        Math.round(
          parseInt(background.slice(offset, offset + 2), 16) * (1 - ratio) +
            parseInt(tint.slice(offset, offset + 2), 16) * ratio,
        )
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")}`;
    if (foregrounds.every((color) => contrastRatio(color, mixed) >= 4.5)) return mixed;
  }
  return background;
}

export function themeSurfaces(colors: Palette) {
  const foregrounds = [
    colors.text,
    colors.muted,
    colors.accent,
    colors.danger,
    colors.success,
    colors.warning,
  ];
  return {
    "accent-soft": tintedSurface(colors.surface, colors.accent, 11, foregrounds),
    "accent-hover": tintedSurface(colors.accent, colors.text, 12, [accentText(colors.accent)]),
    "surface-hover": tintedSurface(colors.raised, colors.text, 15, foregrounds),
    "danger-soft": tintedSurface(colors.surface, colors.danger, 9, foregrounds),
    "danger-hover": tintedSurface(colors.surface, colors.danger, 16, foregrounds),
  };
}
