export type Palette = {
  background: string;
  surface: string;
  raised: string;
  text: string;
  muted: string;
  accent: string;
  border: string;
  danger: string;
  success: string;
  warning: string;
};

export type Theme = {
  version: 1;
  name: string;
  mode: "dark" | "light";
  colors: Palette;
  layout: {
    navigation: "sidebar" | "top";
    density: "comfortable" | "compact";
    posters: "small" | "medium" | "large";
    corners: "soft" | "square";
    backdrops: boolean;
    motion: "system" | "reduced";
  };
};

const layout: Theme["layout"] = {
  navigation: "sidebar",
  density: "comfortable",
  posters: "medium",
  corners: "soft",
  backdrops: true,
  motion: "system",
};

export const themes: readonly Theme[] = [
  {
    version: 1,
    name: "Ember",
    mode: "dark",
    layout,
    colors: {
      background: "#0f1012",
      surface: "#17181b",
      raised: "#212327",
      text: "#f2f2f0",
      muted: "#a4a7ad",
      accent: "#f0b884",
      border: "#4a4d54",
      danger: "#ffacb6",
      success: "#92d5ad",
      warning: "#e8c387",
    },
  },
  {
    version: 1,
    name: "Midnight",
    mode: "dark",
    layout,
    colors: {
      background: "#0c1220",
      surface: "#141e30",
      raised: "#21304a",
      text: "#eef4ff",
      muted: "#a8bbd6",
      accent: "#a6b6ff",
      border: "#60738e",
      danger: "#ffacb6",
      success: "#8ddbc3",
      warning: "#f1c68a",
    },
  },
  {
    version: 1,
    name: "Evergreen",
    mode: "dark",
    layout,
    colors: {
      background: "#0d1513",
      surface: "#16221e",
      raised: "#24372f",
      text: "#edf5ef",
      muted: "#acbfb2",
      accent: "#9cd6b0",
      border: "#5b7667",
      danger: "#ffb2ba",
      success: "#9cd6b0",
      warning: "#e7c58d",
    },
  },
  {
    version: 1,
    name: "Daylight",
    mode: "light",
    layout,
    colors: {
      background: "#f4f3f0",
      surface: "#ffffff",
      raised: "#e9e7e2",
      text: "#22262d",
      muted: "#5d626e",
      accent: "#8b431b",
      border: "#8b8f97",
      danger: "#a62b45",
      success: "#286c46",
      warning: "#785000",
    },
  },
];

export const defaultTheme = themes[0]!;
export const themeStorageKey = "foxytail.design";

function luminance(color: string) {
  const channels = [1, 3, 5].map((offset) => {
    const value = parseInt(color.slice(offset, offset + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return channels[0]! * 0.2126 + channels[1]! * 0.7152 + channels[2]! * 0.0722;
}

export function contrastRatio(first: string, second: string) {
  const a = luminance(first);
  const b = luminance(second);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

export function accentText(accent: string) {
  return contrastRatio(accent, "#000000") >= contrastRatio(accent, "#ffffff")
    ? "#000000"
    : "#ffffff";
}

export function themeMetrics(theme: Theme) {
  const compact = theme.layout.density === "compact";
  return {
    radius: theme.layout.corners === "soft" ? 10 : 3,
    panelRadius: theme.layout.corners === "soft" ? 14 : 5,
    gap: compact ? 12 : 18,
    padding: compact ? 16 : 24,
    posterWidth: { small: 128, medium: 156, large: 196 }[theme.layout.posters],
    controlHeight: 44,
  };
}
