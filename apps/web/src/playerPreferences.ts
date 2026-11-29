import type { Item } from "@foxytail/contracts";
import type { TrackPreferences } from "@foxytail/features";

export const languageCategories = ["movies", "series", "anime"] as const;
export type LanguageCategory = (typeof languageCategories)[number];
export type LanguagePreference = Required<TrackPreferences>;

export function languageCategory(item: Pick<Item, "kind" | "category">): LanguageCategory {
  if (item.category === "anime") return "anime";
  return item.kind === "movie" ? "movies" : "series";
}

export type PlayerPreferences = {
  subtitleSize: number;
  subtitlePosition: "bottom" | "middle" | "top";
  subtitleColor: "white" | "yellow" | "cyan" | "green";
  subtitleStyle: "outline" | "shadow" | "box";
  subtitleFont: "sans-serif" | "serif" | "monospace";
  bufferAhead: number;
  bufferBehind: number;
  volume: number;
  muted: boolean;
  languages: Record<LanguageCategory, LanguagePreference>;
  fit: "contain" | "cover" | "fill";
  nightMode: boolean;
  autoplayNext: boolean;
  skipIntros: boolean;
  maxQuality: number;
  volumeBoost: number;
  brightness: number;
  contrast: number;
  saturation: number;
};

export const defaultPlayerPreferences: PlayerPreferences = {
  subtitleSize: 100,
  subtitlePosition: "bottom",
  subtitleColor: "white",
  subtitleStyle: "outline",
  subtitleFont: "sans-serif",
  bufferAhead: 30,
  bufferBehind: 30,
  volume: 1,
  muted: false,
  languages: {
    movies: { audioLanguage: "en", subtitleLanguage: "", forcedSubtitles: false },
    series: { audioLanguage: "en", subtitleLanguage: "", forcedSubtitles: false },
    anime: { audioLanguage: "ja", subtitleLanguage: "en", forcedSubtitles: true },
  },
  fit: "contain",
  nightMode: false,
  autoplayNext: true,
  skipIntros: false,
  maxQuality: 0,
  volumeBoost: 100,
  brightness: 100,
  contrast: 100,
  saturation: 100,
};

export const playerPreferencesKey = "foxytail.player.preferences";

const choices = {
  subtitlePosition: ["bottom", "middle", "top"],
  subtitleColor: ["white", "yellow", "cyan", "green"],
  subtitleStyle: ["outline", "shadow", "box"],
  subtitleFont: ["sans-serif", "serif", "monospace"],
  fit: ["contain", "cover", "fill"],
} as const;

const numbers = {
  subtitleSize: [75, 100, 125, 150, 200],
  bufferAhead: [15, 30, 60, 120],
  bufferBehind: [0, 30, 60, 120],
  volumeBoost: [100, 150, 200],
  maxQuality: [0, 2160, 1440, 1080, 720, 480, 360],
} as const;

export const maxQualityChoices = numbers.maxQuality;

export const captionColors: Record<PlayerPreferences["subtitleColor"], string> = {
  white: "#fff",
  yellow: "#ffeb3b",
  cyan: "#7fe7ff",
  green: "#9dff9d",
};

export function captionStyle(
  preferences: Pick<PlayerPreferences, "subtitleSize" | "subtitleFont" | "subtitleColor">,
) {
  const scale = preferences.subtitleSize / 100;
  return {
    fontSize: `clamp(${14 * scale}px, ${2.8 * scale}cqw, ${42 * scale}px)`,
    fontFamily: preferences.subtitleFont,
    color: captionColors[preferences.subtitleColor],
  };
}

export const pictureAdjustments = ["brightness", "contrast", "saturation"] as const;
export const pictureAdjustmentRange = { min: 50, max: 150, step: 5 } as const;

function parseLanguage(value: unknown, fallback: LanguagePreference): LanguagePreference {
  const record = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
  const language = (saved: unknown, defaultValue: string) =>
    typeof saved === "string" && saved.length <= 32 ? saved : defaultValue;
  return {
    audioLanguage: language(record.audioLanguage, fallback.audioLanguage),
    subtitleLanguage: language(record.subtitleLanguage, fallback.subtitleLanguage),
    forcedSubtitles:
      typeof record.forcedSubtitles === "boolean"
        ? record.forcedSubtitles
        : fallback.forcedSubtitles,
  };
}

export function parsePlayerPreferences(value: unknown): PlayerPreferences {
  const result: PlayerPreferences = { ...defaultPlayerPreferences };
  if (!value || typeof value !== "object") return result;
  const record = value as Record<string, unknown>;
  for (const key of [
    "subtitleSize",
    "bufferAhead",
    "bufferBehind",
    "volumeBoost",
    "maxQuality",
  ] as const) {
    const saved = record[key];
    if (typeof saved === "number" && (numbers[key] as readonly number[]).includes(saved))
      result[key] = saved;
  }
  const assign = <Key extends keyof typeof choices>(key: Key) => {
    if ((choices[key] as readonly unknown[]).includes(record[key]))
      (result[key] as unknown) = record[key];
  };
  assign("subtitlePosition");
  assign("subtitleColor");
  assign("subtitleStyle");
  assign("subtitleFont");
  assign("fit");
  if (typeof record.volume === "number" && record.volume >= 0 && record.volume <= 1)
    result.volume = record.volume;
  for (const key of ["muted", "nightMode", "autoplayNext", "skipIntros"] as const)
    if (typeof record[key] === "boolean") result[key] = record[key];
  for (const key of pictureAdjustments) {
    const saved = record[key];
    const { min, max, step } = pictureAdjustmentRange;
    if (typeof saved === "number" && saved >= min && saved <= max && saved % step === 0)
      result[key] = saved;
  }
  const languages =
    record.languages && typeof record.languages === "object"
      ? (record.languages as Record<string, unknown>)
      : {};
  result.languages = Object.fromEntries(
    languageCategories.map((category) => [
      category,
      parseLanguage(languages[category], defaultPlayerPreferences.languages[category]),
    ]),
  ) as PlayerPreferences["languages"];
  return result;
}

export function readPlayerPreferences(): PlayerPreferences {
  const saved = localStorage.getItem(playerPreferencesKey);
  if (!saved) return { ...defaultPlayerPreferences };
  try {
    return parsePlayerPreferences(JSON.parse(saved));
  } catch (error) {
    if (error instanceof SyntaxError) return { ...defaultPlayerPreferences };
    throw error;
  }
}

export function savePlayerPreferences(preferences: PlayerPreferences) {
  localStorage.setItem(playerPreferencesKey, JSON.stringify(preferences));
}

export function bufferConfiguration(preferences: PlayerPreferences) {
  return {
    manifest: {
      defaultPresentationDelay: 6,
      hls: { sequenceMode: false, ignoreManifestTimestampsInSegmentsMode: true },
    },
    streaming: {
      bufferingGoal: preferences.bufferAhead,
      bufferBehind: preferences.bufferBehind,
      rebufferingGoal: 2,
      retryParameters: { maxAttempts: 6, baseDelay: 500, backoffFactor: 2 },
    },
  };
}

export function pictureFilter({ brightness, contrast, saturation }: PlayerPreferences) {
  if (brightness === 100 && contrast === 100 && saturation === 100) return undefined;
  return `brightness(${brightness}%) contrast(${contrast}%) saturate(${saturation}%)`;
}

const playbackRateKey = "foxytail.player.rate";

export function readPlaybackRate() {
  const saved = Number(sessionStorage.getItem(playbackRateKey));
  return saved > 0 && saved <= 4 ? saved : 1;
}

export function savePlaybackRate(rate: number) {
  sessionStorage.setItem(playbackRateKey, String(rate));
}

export type TitleTracks = {
  audioLanguage?: string;
  subtitleLanguage?: string;
  subtitleDelay?: number;
};

const maxSubtitleDelay = 600000;

export function savedSubtitleDelay(tracks: TitleTracks | undefined) {
  const delay = tracks?.subtitleDelay;
  return typeof delay === "number" && Math.abs(delay) <= maxSubtitleDelay ? delay : 0;
}

const titleTracksKey = "foxytail.player.title-tracks";
const titleTracksLimit = 200;

export function parseTitleTracks(saved: string | null): Record<string, TitleTracks> {
  if (!saved) return {};
  try {
    const value: unknown = JSON.parse(saved);
    return value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, TitleTracks>)
      : {};
  } catch (error) {
    if (error instanceof SyntaxError) return {};
    throw error;
  }
}

export function withTitleTracks(
  saved: Record<string, TitleTracks>,
  title: string,
  choice: TitleTracks,
) {
  const { [title]: previous, ...others } = saved;
  const entries = Object.entries(others).slice(-(titleTracksLimit - 1));
  return { ...Object.fromEntries(entries), [title]: { ...previous, ...choice } };
}

export function readTitleTracks(title: string): TitleTracks | undefined {
  return parseTitleTracks(localStorage.getItem(titleTracksKey))[title];
}

export function rememberTitleTracks(title: string, choice: TitleTracks) {
  const saved = parseTitleTracks(localStorage.getItem(titleTracksKey));
  localStorage.setItem(titleTracksKey, JSON.stringify(withTitleTracks(saved, title, choice)));
}
