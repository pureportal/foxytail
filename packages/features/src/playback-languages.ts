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
  const audio = languages.audio_language && `${languageName(languages.audio_language)} audio`;
  const subtitles =
    languages.subtitle_mode === "off"
      ? "Subtitles off"
      : languages.subtitle_mode === "forced"
        ? "Forced subtitles"
        : languages.subtitle_mode &&
          (languages.subtitle_language
            ? `${languageName(languages.subtitle_language)} subtitles`
            : "Subtitles on");
  return [audio, subtitles].filter(Boolean).join(" · ") || null;
}
