import type { TrackPreferences } from "@foxytail/features";
import Media from "./specs/NativeMedia";

export const languageCategories = ["movies", "series", "anime"] as const;
export type LanguageCategory = (typeof languageCategories)[number];
export type LanguagePreference = Required<TrackPreferences>;

export const maxQualityChoices = [0, 2160, 1440, 1080, 720, 480, 360] as const;

export type PlaybackPreferences = {
  languages: Record<LanguageCategory, LanguagePreference>;
  autoplayNext: boolean;
  skipIntros: boolean;
  maxQuality: (typeof maxQualityChoices)[number];
};

export async function readPlaybackPreferences() {
  return JSON.parse(await Media.playbackPreferences()) as PlaybackPreferences;
}

export function savePlaybackPreferences(preferences: PlaybackPreferences) {
  return Media.savePlaybackPreferences(JSON.stringify(preferences));
}
