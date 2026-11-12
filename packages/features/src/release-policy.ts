import type { QualityTier, ReleaseFormat, ReleasePolicy } from "@foxytail/contracts";
import { isBookKind } from "./books.ts";

const releaseFormats: { id: ReleaseFormat; label: string }[] = [
  { id: "any", label: "Any" },
  { id: "flac", label: "FLAC" },
  { id: "mp3", label: "MP3" },
  { id: "video720p", label: "720p" },
  { id: "video1080p", label: "1080p" },
  { id: "video2160p", label: "2160p" },
];

export function isVideoKind(kind: string) {
  return kind !== "music" && !isBookKind(kind);
}

export function releaseFormatsFor(kind: string) {
  if (isBookKind(kind)) return [];
  return releaseFormats.filter(
    (format) =>
      format.id === "any" ||
      (kind === "music"
        ? format.id === "flac" || format.id === "mp3"
        : format.id.startsWith("video")),
  );
}

export const releaseReasons: Record<string, string> = {
  provider_identity_matched: "Provider identity +200",
  provider_identity_mismatch: "Wrong provider identity",
  season_mismatch: "Wrong season",
  episode_mismatch: "Wrong episode",
  episode_scope_requires_review: "Check the season and episodes before downloading.",
  absolute_numbering_requires_review: "Check absolute numbering before downloading.",
  identity_requires_review: "Check the title and edition before downloading.",
  category_mismatch: "Wrong category",
  password_required: "Password required",
  inner_archive_requires_review: "Inner archive requires review",
  below_minimum_size: "Below minimum size",
  above_maximum_size: "Above maximum size",
  format_mismatch: "Wrong format",
  language_mismatch: "Language does not match",
  required_words_missing: "Required words missing",
  excluded_words_present: "Excluded words present",
  preferred_format: "Preferred format +100",
  preferred_language: "Preferred language +25",
  requested_language: "Requested language +40",
  required_words_matched: "Required words +20",
  preferred_group: "Preferred group +80",
  blocked_group: "Blocked group",
  below_minimum_score: "Below the minimum score",
  resolution_not_accepted: "Resolution not accepted",
  size_per_hour_too_low: "Too small per hour",
  size_per_hour_too_high: "Too large per hour",
  blocked_source: "Blocked source",
  blocked_codec: "Blocked codec",
  blocked_hdr: "Blocked dynamic range",
  blocked_audio: "Blocked audio",
  required_source_missing: "Not a required source",
  required_codec_missing: "Not a required codec",
  required_hdr_missing: "Not a required dynamic range",
  required_audio_missing: "Not a required audio format",
  required_trait_missing: "A required trait is missing",
  pack_not_allowed: "Season packs are turned off",
  episode_not_allowed: "Only season packs are wanted",
  poor_audio_blocked: "Poor audio source",
  upscaled_blocked: "Upscaled",
  subtitled_blocked: "Subtitles added by the release",
  dual_audio_blocked: "Dual audio",
  dub_only_blocked: "Dub without the original language",
  title_year_matched: "Title and year confirmed +150",
  title_author_matched: "Title and author confirmed +150",
  title_matched: "Title confirmed +75",
  preferred_book_format: "Book format",
  audiobook_release: "Audiobook",
  volume_mismatch: "Volume not in this series",
  title_mismatch: "Different title",
  year_mismatch: "Different year",
  above_target_resolution: "Above the target resolution",
  below_target_resolution: "Below the target resolution",
  bitrate_too_low: "File too small for its resolution",
  pre_release_source: "Cinema copy",
  disc_image: "Disc image",
  three_dimensional: "3D version",
  hardcoded_subtitles: "Burned-in subtitles",
};

export type ReleasePolicyDraft = {
  base?: ReleasePolicy;
  tier: QualityTier;
  targetResolution: string;
  format: ReleaseFormat;
  minSize: string;
  maxSize: string;
  language: string;
  required: string;
  excluded: string;
  groups: string;
};

export function releasePolicy(draft: ReleasePolicyDraft): ReleasePolicy {
  const size = (value: string) => {
    if (!value.trim()) return null;
    const number = Number(value);
    const bytes = Math.round(number * 1024 * 1024);
    if (!Number.isSafeInteger(bytes) || bytes <= 0)
      throw new Error("Enter a positive size in MiB.");
    return bytes;
  };
  const min = size(draft.minSize),
    max = size(draft.maxSize);
  if (min != null && max != null && min > max)
    throw new Error("Maximum size must be at least the minimum size.");
  const words = (value: string) =>
    value
      .split(",")
      .map((word) => word.trim())
      .filter(Boolean);
  return {
    ...draft.base,
    tier: draft.tier,
    target_resolution: draft.targetResolution ? Number(draft.targetResolution) : null,
    format: draft.format,
    min_size: min,
    max_size: max,
    language: draft.language.trim() || null,
    required_words: words(draft.required),
    excluded_words: words(draft.excluded),
    preferred_groups: words(draft.groups),
  } as ReleasePolicy;
}

export function releasePolicyDraft(policy?: ReleasePolicy): ReleasePolicyDraft {
  return {
    ...(policy ? { base: policy } : {}),
    tier: policy?.tier ?? "balanced",
    targetResolution: policy?.target_resolution ? String(policy.target_resolution) : "",
    format: policy?.format ?? "any",
    minSize: policy?.min_size != null ? String(policy.min_size / (1024 * 1024)) : "",
    maxSize: policy?.max_size != null ? String(policy.max_size / (1024 * 1024)) : "",
    language: policy?.language ?? "",
    required: policy?.required_words.join(", ") ?? "",
    excluded: policy?.excluded_words.join(", ") ?? "",
    groups: policy?.preferred_groups.join(", ") ?? "",
  };
}
