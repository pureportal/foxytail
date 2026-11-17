import type {
  DiscoverVersion,
  ReleaseFeature,
  ReleasePreferences,
  VersionChoice,
  WantedVersions,
} from "@foxytail/contracts";

export const mediaLanguages = [
  ["de", "German"],
  ["en", "English"],
  ["fr", "French"],
  ["es", "Spanish"],
  ["it", "Italian"],
  ["ja", "Japanese"],
  ["ko", "Korean"],
  ["pt", "Portuguese"],
  ["ru", "Russian"],
  ["zh", "Chinese"],
  ["nl", "Dutch"],
  ["pl", "Polish"],
  ["sv", "Swedish"],
  ["da", "Danish"],
  ["no", "Norwegian"],
  ["fi", "Finnish"],
  ["tr", "Turkish"],
  ["hi", "Hindi"],
  ["ar", "Arabic"],
] as const;

export const versionResolutions = [2160, 1080, 720, 480] as const;

export const fallbackWaits: readonly (readonly [number, string])[] = [
  [0, "Don't wait"],
  [6, "6 hours"],
  [24, "1 day"],
  [72, "3 days"],
  [168, "1 week"],
];

export type VersionCategory = Exclude<keyof WantedVersions, "default">;

export const versionCategories: { id: VersionCategory; label: string; restricted: boolean }[] = [
  { id: "movies", label: "Movies", restricted: false },
  { id: "series", label: "Series", restricted: false },
  { id: "anime", label: "Anime", restricted: false },
  { id: "adult", label: "Adult", restricted: true },
  { id: "hentai", label: "Hentai", restricted: true },
];

const categoryOfKind: Record<string, VersionCategory> = {
  movie: "movies",
  anime_movie: "anime",
  series: "series",
  anime: "anime",
  adult: "adult",
  hentai: "hentai",
};

export function versionCategoryOf(kind: string): VersionCategory | null {
  return categoryOfKind[kind] ?? null;
}

export function wantedResolution(versions: WantedVersions, kind: string) {
  const category = versionCategoryOf(kind);
  return category ? (versions[category] ?? versions.default).wanted : null;
}

export const featureDetails: Record<ReleaseFeature, { label: string; hint: string }> = {
  original_audio: { label: "Original audio", hint: "The language the title was made in." },
  hdr: { label: "HDR", hint: "Brighter highlights and richer colour on HDR screens." },
  surround_sound: { label: "Surround sound", hint: "5.1 or 7.1 audio for speaker systems." },
  bluray: { label: "Blu-ray source", hint: "Made from the disc, usually sharper than streaming." },
  hevc: {
    label: "HEVC (x265)",
    hint: "Same picture in smaller files. Older devices may need conversion.",
  },
  trusted_groups: { label: "Trusted groups", hint: "Releases from well-known, reliable encoders." },
  uncensored: { label: "Uncensored", hint: "Uncut anime and hentai releases." },
  dual_audio: { label: "Multiple languages", hint: "Several audio languages in one file." },
  dolby_vision: { label: "Dolby Vision", hint: "Scene-by-scene HDR for TVs that support it." },
  immersive_audio: { label: "Atmos or DTS:X", hint: "Sound from above for 3D audio setups." },
  lossless_audio: { label: "Lossless audio", hint: "TrueHD, DTS-HD MA or FLAC, as on the disc." },
  season_packs: { label: "Season packs", hint: "A whole season in one download." },
  smaller_files: { label: "Smaller files", hint: "Lighter downloads that still look good." },
  remux: { label: "Remux", hint: "Untouched disc copy. Very large files." },
  av1: { label: "AV1", hint: "Smallest files. Many TVs cannot play it directly." },
};

export function withWanted(choice: VersionChoice, wanted: number): VersionChoice {
  return { ...choice, wanted, fallback: Math.min(choice.fallback, wanted) };
}

export function withVersion(
  versions: WantedVersions,
  category: VersionCategory,
  choice: VersionChoice | null,
): WantedVersions {
  return { ...versions, [category]: choice };
}

export function movedFeature(
  preferences: ReleasePreferences,
  from: number,
  to: number,
): ReleasePreferences {
  const features = [...preferences.features];
  const [moved] = features.splice(from, 1);
  if (!moved) return preferences;
  features.splice(Math.max(0, Math.min(to, features.length)), 0, moved);
  return { ...preferences, features };
}

export function toggledFeature(
  preferences: ReleasePreferences,
  feature: ReleaseFeature,
  wanted: boolean,
): ReleasePreferences {
  return {
    ...preferences,
    features: preferences.features.map((choice) =>
      choice.feature === feature ? { ...choice, wanted } : choice,
    ),
  };
}

export function parseWordList(value: string) {
  return value
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);
}

export function wordList(values: readonly string[] | undefined) {
  return (values ?? []).join(", ");
}

export function resolutionClass(resolution: number) {
  return resolution >= 2160 ? 2160 : resolution >= 1080 ? 1080 : resolution >= 720 ? 720 : 480;
}

export function heldVersions(resolutions: readonly number[]): DiscoverVersion[] {
  return [...new Set(resolutions.map(resolutionClass))]
    .sort((a, b) => b - a)
    .map((resolution) => ({ resolution, held: true, request: null }));
}

export function extraResolutions(versions: readonly DiscoverVersion[] | undefined) {
  const taken = new Set((versions ?? []).map((version) => version.resolution));
  return versionResolutions.filter((resolution) => !taken.has(resolution));
}

export const wantedListFields = [
  ["preferred_groups", "Preferred groups"],
  ["blocked_groups", "Blocked groups"],
  ["excluded_words", "Excluded words"],
  ["preferred_languages", "Preferred audio languages"],
] as const;

export type WantedListField = (typeof wantedListFields)[number][0];
