import type { ReleaseFormat } from "@foxytail/contracts";
import { isBookKind } from "./books.ts";

export function isVideoKind(kind: string) {
  return kind !== "music" && !isBookKind(kind);
}

export const musicFormats: { id: ReleaseFormat; label: string }[] = [
  { id: "any", label: "Any" },
  { id: "flac", label: "FLAC" },
  { id: "mp3", label: "MP3" },
];

export const releaseReasons: Record<string, string> = {
  provider_identity_matched: "Provider identity +200",
  provider_identity_mismatch: "Wrong provider identity",
  season_mismatch: "Wrong season",
  episode_mismatch: "Wrong episode",
  episode_scope_requires_review: "Check the season and episodes before downloading.",
  absolute_numbering_requires_review: "Check absolute numbering before downloading.",
  identity_requires_review: "Check the title and edition before downloading.",
  identity_confirmed_by_assistant: "Confirmed by AI",
  identity_rejected_by_assistant: "Another title, according to AI",
  category_mismatch: "Wrong category",
  password_required: "Password required",
  inner_archive_requires_review: "Inner archive requires review",
  format_mismatch: "Wrong format",
  language_mismatch: "Language does not match",
  excluded_words_present: "Excluded words present",
  preferred_format: "Preferred format +100",
  preferred_language: "Preferred language +25",
  requested_language: "Requested language +40",
  preferred_group: "Preferred group +80",
  blocked_group: "Blocked group",
  title_year_matched: "Title and year confirmed +150",
  title_author_matched: "Title and author confirmed +150",
  title_matched: "Title confirmed +75",
  preferred_book_format: "Book format",
  audiobook_release: "Audiobook",
  volume_mismatch: "Volume not in this series",
  title_mismatch: "Different title",
  year_mismatch: "Different year",
  above_wanted_resolution: "Above the wanted quality",
  below_fallback_resolution: "Below the lowest accepted quality",
  resolution_unknown: "Resolution unknown",
  bitrate_too_low: "File too small for its resolution",
  pre_release_source: "Cinema copy",
  disc_image: "Disc image",
  three_dimensional: "3D version",
  hardcoded_subtitles: "Burned-in subtitles",
  upgrade_drops_language: "Drops a language you keep",
  upgrade_lower_resolution: "Lower resolution than your copy",
  upgrade_gain_too_small: "Not clearly better than your copy",
};

export const upgradeGains: Record<string, string> = {
  resolution: "Higher resolution",
  quality: "Better quality",
  efficiency: "Same quality, less space",
};

export type ReleaseSearchDraft = {
  resolution: string;
  format: ReleaseFormat;
  query: string;
};

export const blankReleaseSearch: ReleaseSearchDraft = { resolution: "", format: "any", query: "" };

export function releaseSearchInput(indexer: string, draft: ReleaseSearchDraft) {
  return {
    indexer_id: indexer,
    resolution: draft.resolution ? Number(draft.resolution) : null,
    format: draft.format,
    query: draft.query.trim() || null,
  };
}
