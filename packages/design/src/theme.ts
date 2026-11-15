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

export type FontFamily = "sans" | "serif";

export const posterRatings = [
  "off",
  "median",
  "critics",
  "audience",
  "tmdb",
  "imdb",
  "rotten_tomatoes",
  "rotten_tomatoes_audience",
  "metacritic",
  "trakt",
  "letterboxd",
] as const;
export type PosterRating = (typeof posterRatings)[number];

export type Theme = {
  version: 2;
  name: string;
  mode: "dark" | "light";
  colors: Palette;
  typography: {
    scale: number;
    family: FontFamily;
  };
  layout: {
    navigation: "sidebar" | "top";
    spacing: number;
    radius: number;
    posterWidth: number;
    backdrops: boolean;
    rating: PosterRating;
    motion: "system" | "reduced";
  };
};

export type Range = { min: number; max: number; step: number };

export const themeRanges = {
  scale: { min: 80, max: 140, step: 5 },
  spacing: { min: 60, max: 150, step: 5 },
  radius: { min: 0, max: 28, step: 1 },
  posterWidth: { min: 112, max: 260, step: 4 },
} as const satisfies Record<string, Range>;

export const themeSteps = {
  scale: [
    ["Small", 90],
    ["Default", 100],
    ["Large", 115],
    ["Extra large", 130],
  ],
  spacing: [
    ["Compact", 80],
    ["Comfortable", 100],
    ["Spacious", 125],
  ],
  radius: [
    ["Square", 4],
    ["Soft", 12],
    ["Round", 22],
  ],
  posterWidth: [
    ["Small", 136],
    ["Medium", 168],
    ["Large", 208],
  ],
} as const satisfies Record<keyof typeof themeRanges, readonly (readonly [string, number])[]>;

const typography: Theme["typography"] = { scale: 100, family: "sans" };

const layout: Theme["layout"] = {
  navigation: "sidebar",
  spacing: 100,
  radius: 12,
  posterWidth: 168,
  backdrops: true,
  rating: "off",
  motion: "system",
};

function preset(name: string, mode: Theme["mode"], colors: Palette): Theme {
  return { version: 2, name, mode, colors, typography, layout };
}

export const themes: readonly Theme[] = [
  preset("Ember", "dark", {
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
  }),
  preset("Midnight", "dark", {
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
  }),
  preset("Evergreen", "dark", {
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
  }),
  preset("Graphite", "dark", {
    background: "#000000",
    surface: "#0b0b0c",
    raised: "#18181a",
    text: "#f5f5f5",
    muted: "#a3a3a8",
    accent: "#e5e5e5",
    border: "#55555b",
    danger: "#ffa3ad",
    success: "#8fdcae",
    warning: "#f0c97f",
  }),
  preset("Rosé", "dark", {
    background: "#150e12",
    surface: "#1f151b",
    raised: "#2e2029",
    text: "#fbeff4",
    muted: "#c7aab8",
    accent: "#f5a3c2",
    border: "#6e5363",
    danger: "#ffb0a8",
    success: "#9fd9b5",
    warning: "#eec58a",
  }),
  preset("Ocean", "dark", {
    background: "#07161b",
    surface: "#0e2128",
    raised: "#183139",
    text: "#e8f8fb",
    muted: "#9fc1c9",
    accent: "#6fd6e3",
    border: "#4d6f78",
    danger: "#ffadb3",
    success: "#8fe0b4",
    warning: "#efc887",
  }),
  preset("Daylight", "light", {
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
  }),
  preset("Paper", "light", {
    background: "#f6f1e7",
    surface: "#fffcf5",
    raised: "#ece4d4",
    text: "#2b2620",
    muted: "#625a4e",
    accent: "#1f5f8b",
    border: "#91877a",
    danger: "#9d2a3a",
    success: "#2b6a3e",
    warning: "#714d00",
  }),
  preset("High contrast", "dark", {
    background: "#000000",
    surface: "#000000",
    raised: "#121212",
    text: "#ffffff",
    muted: "#d6d6d6",
    accent: "#ffd400",
    border: "#ffffff",
    danger: "#ff8a95",
    success: "#6ef2a0",
    warning: "#ffd400",
  }),
];

export const defaultTheme = themes[0]!;
export const themeStorageKey = "foxytail.appearance";

export const accentSwatches = [
  "#f0b884",
  "#ffcf70",
  "#9cd6b0",
  "#6fd6e3",
  "#a6b6ff",
  "#c9a7ff",
  "#f5a3c2",
  "#ff9e8a",
  "#8b431b",
  "#1f5f8b",
  "#2b6a3e",
  "#7a2e8c",
] as const;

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

export const readableSurfaces = ["background", "surface", "raised"] as const;
export const readableForegrounds = [
  "text",
  "muted",
  "accent",
  "danger",
  "success",
  "warning",
] as const;
export const minimumContrast = 4.5;

export function contrastIssues(colors: Palette) {
  return readableSurfaces.flatMap((background) =>
    readableForegrounds
      .filter(
        (foreground) => contrastRatio(colors[foreground], colors[background]) < minimumContrast,
      )
      .map((foreground) => ({ foreground, background })),
  );
}

export function accentChoices(colors: Palette) {
  return accentSwatches.filter((accent) =>
    readableSurfaces.every((surface) => contrastRatio(accent, colors[surface]) >= minimumContrast),
  );
}

export function themeStep(key: keyof typeof themeSteps, value: number) {
  return themeSteps[key].find(([, step]) => step === value)?.[0] ?? null;
}

export function themeMetrics(theme: Theme) {
  const { spacing, radius, posterWidth } = theme.layout;
  return {
    radius,
    panelRadius: Math.min(32, Math.round(radius * 1.65)),
    gap: Math.round((20 * spacing) / 100),
    padding: Math.round((24 * spacing) / 100),
    posterWidth,
    controlHeight: 44,
    fontScale: theme.typography.scale / 100,
  };
}
