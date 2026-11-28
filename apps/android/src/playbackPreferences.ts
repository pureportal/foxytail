import type { TrackPreferences } from "@foxytail/features";
import Media from "./specs/NativeMedia";

export const languageCategories = ["movies", "series", "anime"] as const;
export type LanguageCategory = (typeof languageCategories)[number];
export type LanguagePreference = Required<TrackPreferences>;

export const maxQualityChoices = [0, 2160, 1440, 1080, 720, 480, 360] as const;
export const subtitleSizes = [75, 100, 125, 150, 200] as const;
export const subtitlePositions = ["bottom", "middle", "top"] as const;
export const subtitleStyles = ["outline", "shadow", "box", "system"] as const;
export const subtitleColors = ["white", "yellow", "cyan", "green"] as const;
export const subtitleFonts = ["sans-serif", "serif", "monospace"] as const;
export const bufferAheadChoices = [15, 30, 60, 120] as const;
export const bufferBehindChoices = [0, 30, 60, 120] as const;

export type PlaybackPreferences = {
  languages: Record<LanguageCategory, LanguagePreference>;
  autoplayNext: boolean;
  skipIntros: boolean;
  maxQuality: (typeof maxQualityChoices)[number];
  subtitleSize: (typeof subtitleSizes)[number];
  subtitlePosition: (typeof subtitlePositions)[number];
  subtitleStyle: (typeof subtitleStyles)[number];
  subtitleColor: (typeof subtitleColors)[number];
  subtitleFont: (typeof subtitleFonts)[number];
  bufferAhead: (typeof bufferAheadChoices)[number];
  bufferBehind: (typeof bufferBehindChoices)[number];
};

export async function readPlaybackPreferences() {
  return JSON.parse(await Media.playbackPreferences()) as PlaybackPreferences;
}

export function savePlaybackPreferences(preferences: PlaybackPreferences) {
  return Media.savePlaybackPreferences(JSON.stringify(preferences));
}
