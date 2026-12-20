import type { PlaybackLanguages, SubtitleMode, TitleLanguages } from "@foxytail/contracts";
import { languageName } from "./playback-tracks.ts";

export type LanguageCategory = keyof PlaybackLanguages;

export const languageCategories: LanguageCategory[] = ["movies", "series", "anime"];

export const languageCategoryNames: Record<LanguageCategory, string> = {
  movies: "Movies",
  series: "Series",
  anime: "Anime",
};

export const subtitleModes: { mode: SubtitleMode; name: string }[] = [
  { mode: "off", name: "Off" },
  { mode: "forced", name: "Forced only" },
  { mode: "foreign", name: "For foreign audio" },
  { mode: "always", name: "Always" },
];

export function subtitleLanguagesApply(mode: SubtitleMode): boolean {
  return mode === "foreign" || mode === "always";
}

export function rememberedLanguages(languages: TitleLanguages): string | null {
  const audio = languages.audioLanguage && `${languageName(languages.audioLanguage)} audio`;
  const subtitles =
    languages.subtitleMode === "off"
      ? "Subtitles off"
      : languages.subtitleMode === "forced"
        ? "Forced subtitles"
        : languages.subtitleMode &&
          (languages.subtitleLanguage
            ? `${languageName(languages.subtitleLanguage)} subtitles`
            : "Subtitles on");
  return [audio, subtitles].filter(Boolean).join(" · ") || null;
}
