import type { MediaRequest } from "@foxytail/contracts";
import { isBookKind } from "./books.ts";
import { languageName } from "./playback-tracks.ts";
import { releaseReasons } from "./release-policy.ts";

export const requestStages = ["Search", "Download", "Import", "Ready"] as const;

export type RequestProgress = {
  step: number;
  label: string;
  detail: string | null;
  percentage: number | null;
  attention: boolean;
};

const attentionText: Record<string, string> = {
  provider_unavailable: "The indexer did not respond. Resume to try again.",
  invalid_indexer_response: "The indexer sent an unreadable answer. Resume to try again.",
  invalid_indexer_nzb: "The indexer sent an unusable file. Resume to try another release.",
  indexer_rate_limited: "The indexer limit was reached. Resume later.",
  download_failed: "The downloader could not finish this download. Resume to try another release.",
  download_missing: "The download disappeared from the downloader. Resume to try again.",
  download_submission_failed: "The downloader did not accept the download. Resume to try again.",
  import_failed: "The files could not be moved to the library. Resume to try again.",
  import_identity_review: "Confirm these files belong to this title.",
  import_identity_mismatch: "The files belong to a different title. Resume to try another release.",
  import_manifest_changed: "The downloaded files changed. Resume to check them again.",
  import_scope_unresolved: "The episodes could not be matched. Confirm them in Downloads.",
  catalog_media_unavailable: "The library file is unavailable. Check the storage.",
};

const searchText: Record<string, string> = {
  automatic_identity_review: "Choose a release: none could be confirmed automatically.",
  automatic_search_incomplete: "Search incomplete. Retrying.",
  automatic_release_already_submitted: "Every matching release was already tried.",
  indexer_rate_limited: "The indexer limit was reached. Retrying later.",
  indexer_unavailable: "The indexer did not respond. Retrying later.",
  invalid_indexer_response: "The indexer sent an unreadable answer. Retrying later.",
  provider_unavailable: "The indexer did not respond. Retrying later.",
  import_library_unavailable: "The target library is offline.",
  import_scope_unresolved: "The episode list is not available yet.",
  automatic_confirmation_required: "Choose a release to download.",
  automatic_waiting_for_better: "Waiting for a better release.",
};

const minute = 60_000;

function when(value: string | null | undefined) {
  if (!value) return null;
  const now = new Date();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  const minutes = Math.round((date.getTime() - now.getTime()) / minute);
  if (minutes < 1) return "now";
  if (minutes < 60) return `in ${minutes} min`;
  const clock = date.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (date.toDateString() === now.toDateString()) return `today at ${clock}`;
  if (date.toDateString() === tomorrow.toDateString()) return `tomorrow at ${clock}`;
  const day = date.toLocaleDateString(undefined, {
    weekday: "short",
    day: "numeric",
    month: "short",
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
  return minutes < 7 * 24 * 60 ? `on ${day} at ${clock}` : `on ${day}`;
}

function searchSummary(activity: NonNullable<MediaRequest["activity"]>, next: string | null) {
  const summary = activity.last_search;
  const found = summary
    ? summary.found === 0
      ? "Nothing found"
      : `${summary.found} found${summary.reason ? `, mostly: ${(releaseReasons[summary.reason] ?? summary.reason.replaceAll("_", " ")).toLowerCase()}` : ""}`
    : null;
  return [found, next ? `Next check ${next}` : null].filter(Boolean).join(". ") || null;
}

function waitingLabel(request: MediaRequest) {
  const held = request.library_languages ?? [];
  const wanted = (request.languages ?? []).filter((language) => !held.includes(language));
  if (held.length && wanted.length)
    return `Looking for ${wanted.map((language) => languageName(language) || language).join(", ")}`;
  const summary = request.episode_summary;
  if (!summary || summary.available === 0) return "No matching release yet";
  const missing = summary.released - summary.available;
  if (missing <= 0) return "Waiting for new episodes";
  return `Looking for ${missing} missing ${missing === 1 ? "episode" : "episodes"}`;
}

export function requestProgress(request: MediaRequest): RequestProgress {
  const library = request.download?.library ?? request.activity?.target_library ?? null;
  const base = { detail: null, percentage: null, attention: false };
  if (request.reason === "catalog_media_unavailable")
    return {
      ...base,
      step: 2,
      label: "Media unavailable",
      detail: attentionText.catalog_media_unavailable ?? null,
      attention: true,
    };
  switch (request.status) {
    case "awaiting_approval":
      return { ...base, step: 0, label: "Waiting for approval" };
    case "monitoring": {
      if (request.submission_pending) return { ...base, step: 1, label: "Sending to downloader" };
      if (request.activity?.searching)
        return {
          ...base,
          step: 0,
          label:
            request.reason === "download_retry"
              ? "Trying another release"
              : request.reason === "automatic_retry"
                ? "Trying again"
                : "Searching",
        };
      const error = request.activity?.monitor_error;
      if (error) return { ...base, step: 0, label: "Searching", detail: searchText[error] ?? null };
      const next = when(request.activity?.next_search_at);
      if (request.activity?.last_search_at)
        return {
          ...base,
          step: 0,
          label: waitingLabel(request),
          detail: searchSummary(request.activity, next),
        };
      if (request.automatic_acquisition) return { ...base, step: 0, label: "Searching" };
      return { ...base, step: 0, label: "Ready for a release" };
    }
    case "selected":
      return { ...base, step: 1, label: "Sending to downloader" };
    case "submitted":
      return { ...base, step: 1, label: "Queued" };
    case "downloading": {
      if (request.reason === "download_post_processing")
        return { ...base, step: 1, label: "Unpacking", percentage: 100 };
      if (request.reason === "download_paused")
        return {
          ...base,
          step: 1,
          label: "Paused",
          percentage: request.download?.percentage ?? null,
        };
      return {
        ...base,
        step: 1,
        label: "Downloading",
        percentage: request.download?.percentage ?? null,
      };
    }
    case "validating":
      return { ...base, step: 2, label: "Checking files" };
    case "importing":
      return {
        ...base,
        step: 2,
        label: library ? `Moving to ${library}` : "Moving to library",
      };
    case "available":
      return {
        ...base,
        step: 3,
        label: isBookKind(request.kind)
          ? "Ready to read"
          : request.kind === "music"
            ? "Ready to listen"
            : "Ready to watch",
      };
    case "needs_attention": {
      if (request.reason === "import_quality_check")
        return { ...base, step: 2, label: "Checking files" };
      const retry = when(request.retry_at);
      if (retry)
        return {
          ...base,
          step: request.download ? 1 : 0,
          label: "Trying again soon",
          detail: `Next try ${retry}`,
        };
      return {
        ...base,
        step: request.download ? 1 : 0,
        label: "Needs attention",
        detail: attentionText[request.reason ?? ""] ?? null,
        attention: true,
      };
    }
    case "rejected":
      return { ...base, step: 0, label: "Rejected" };
    case "cancelled":
      return { ...base, step: 0, label: "Cancelled" };
    default:
      return { ...base, step: 0, label: request.status.replaceAll("_", " ") };
  }
}

export const qualityTierLabels = {
  balanced: "Balanced",
  best: "Best quality",
  compact: "Smaller files",
} as const;
export type QualityTierChoice = keyof typeof qualityTierLabels;

const scoreLabels: Record<string, string> = {
  resolution_on_target: "Target resolution",
  resolution_below_target: "Below target resolution",
  resolution: "Resolution",
  resolution_unknown: "Unknown resolution",
  source: "Source",
  codec: "Video codec",
  hdr: "HDR",
  audio: "Audio",
  bitrate_healthy: "Healthy bitrate",
  bitrate_compact: "Efficient size",
  bitrate_starved: "Low bitrate",
  bitrate_high: "High bitrate",
  bitrate_excessive: "Oversized",
  language_requested: "Requested language",
  language_original: "Original language",
  language_dub_only: "Dub only",
  language_unknown: "Unknown language",
  trusted_group: "Trusted group",
  low_quality_group: "Low-quality group",
  proper_or_repack: "Proper or repack",
  season_pack: "Season pack",
  pack_preferred: "Season pack preferred",
  season_pack_oversized: "Season pack for one episode",
  resolution_accepted: "Accepted resolution",
  language_preferred: "Preferred language",
  preferred_source: "Preferred source",
  avoided_source: "Avoided source",
  preferred_codec: "Preferred codec",
  avoided_codec: "Avoided codec",
  preferred_hdr: "Preferred dynamic range",
  avoided_hdr: "Avoided dynamic range",
  preferred_audio: "Preferred audio",
  avoided_audio: "Avoided audio",
  dual_audio: "Dual audio",
  disc_image: "Disc image",
  three_dimensional: "3D",
  hardcoded_subtitles: "Burned-in subtitles",
  poor_audio_source: "Poor audio source",
  upscaled: "Upscaled",
  subtitled_release: "Subtitles added by the release",
};

export function scoreLabel(code: string) {
  return scoreLabels[code] ?? code.replaceAll("_", " ");
}

export const sourceLabels: Record<string, string> = {
  remux: "Remux",
  bluray: "Blu-ray",
  web_dl: "WEB-DL",
  web_rip: "WEBRip",
  hdtv: "HDTV",
  dvd: "DVD",
  pre_release: "Cinema copy",
};
export const hdrLabels: Record<string, string> = {
  hlg: "HLG",
  hdr10: "HDR10",
  hdr10_plus: "HDR10+",
  dolby_vision: "Dolby Vision",
  dolby_vision_hdr: "Dolby Vision + HDR",
  dolby_vision_hdr10_plus: "Dolby Vision + HDR10+",
};
export const codecLabels: Record<string, string> = {
  av1: "AV1",
  hevc: "HEVC",
  avc: "H.264",
  vc1: "VC-1",
  mpeg2: "MPEG-2",
};
export const audioLabels: Record<string, string> = {
  true_hd_atmos: "TrueHD Atmos",
  dts_x: "DTS:X",
  true_hd: "TrueHD",
  dts_hd_ma: "DTS-HD MA",
  flac: "FLAC",
  lpcm: "LPCM",
  e_ac3_atmos: "EAC3 Atmos",
  dts_hd: "DTS-HD",
  e_ac3: "EAC3",
  dts: "DTS",
  ac3: "AC3",
  opus: "Opus",
  aac: "AAC",
  mp3: "MP3",
};

export type ReleaseTraitsView = NonNullable<NonNullable<MediaRequest["download"]>["traits"]>;

export function releaseFacts(traits: ReleaseTraitsView | null | undefined) {
  if (!traits) return [];
  return [
    traits.resolution ? `${traits.resolution === 2160 ? "4K" : `${traits.resolution}p`}` : null,
    sourceLabels[traits.source] ?? null,
    codecLabels[traits.codec] ?? null,
    hdrLabels[traits.hdr] ?? null,
    traits.edition ?? null,
    audioLabels[traits.audio]
      ? `${audioLabels[traits.audio]}${traits.channels ? ` ${traits.channels}` : ""}`
      : null,
    traits.languages.length ? traits.languages.map((code) => code.toUpperCase()).join(" + ") : null,
    traits.group ?? null,
  ].filter((fact): fact is string => Boolean(fact));
}

export function packLabel(traits: ReleaseTraitsView | null | undefined) {
  if (!traits) return null;
  if (traits.complete_series) return "Complete series";
  if (traits.episodes.length > 1) return `${traits.episodes.length} episodes`;
  if (traits.season == null || traits.episodes.length) return null;
  return traits.last_season != null
    ? `Seasons ${traits.season}–${traits.last_season}`
    : `Season ${traits.season} pack`;
}

export const skippedFileText: Record<string, string> = {
  already_in_library: "Already in the library",
  duplicate_episode: "Another copy was kept",
  outside_request: "Not part of this request",
  unnumbered: "Episode number not recognised",
};

export function formatBytes(bytes: number | null | undefined) {
  if (!bytes) return null;
  const terabytes = bytes / 1_000_000_000_000;
  if (terabytes >= 1) return `${terabytes.toFixed(terabytes >= 10 ? 0 : 1)} TB`;
  const gigabytes = bytes / 1_000_000_000;
  return gigabytes >= 1
    ? `${gigabytes.toFixed(gigabytes >= 10 ? 0 : 1)} GB`
    : `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;
}

export function requestAssistantNote(request: MediaRequest) {
  const note = request.assistant;
  return note && ["monitoring", "needs_attention"].includes(request.status) ? note.summary : null;
}
