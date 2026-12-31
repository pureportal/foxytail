import type { MediaRequest } from "@foxytail/contracts";
import { isBookKind } from "./books.ts";
import { languageName } from "./playback-tracks.ts";
import { releaseReasons } from "./release-policy.ts";
import { requestRelease } from "./request-release.ts";

export const requestStages = ["Search", "Download", "Import", "Ready"] as const;

export type RequestTone =
  | "idle"
  | "working"
  | "queued"
  | "blocked"
  | "active"
  | "paused"
  | "attention"
  | "done";

export type RequestProgress = {
  step: number;
  label: string;
  detail: string | null;
  percentage: number | null;
  tone: RequestTone;
};

type Explanation = { label: string; detail: string | null };

const attentionReasons: Record<string, Explanation> = {
  provider_unavailable: { label: "Indexer not responding", detail: null },
  invalid_indexer_response: { label: "Indexer sent an unreadable answer", detail: null },
  invalid_indexer_nzb: { label: "Release file unusable", detail: null },
  indexer_rate_limited: { label: "Indexer limit reached", detail: null },
  download_failed: { label: "Download failed", detail: null },
  download_missing: { label: "Download disappeared", detail: null },
  download_submission_failed: { label: "Downloader refused the download", detail: null },
  download_submission_rejected: { label: "Downloader refused the download", detail: null },
  submission_expired: { label: "Download did not start", detail: null },
  automatic_acquisition_failed: { label: "Download did not start", detail: null },
  automatic_search_incomplete: { label: "Search incomplete", detail: null },
  import_failed: { label: "Import failed", detail: "The files could not be moved to the library." },
  import_storage_full: {
    label: "Library disks full",
    detail: "Free up space on the library disks.",
  },
  import_identity_review: {
    label: "Check the files",
    detail: "Confirm these files belong to this title.",
  },
  import_identity_mismatch: {
    label: "Wrong title downloaded",
    detail: "Search again to try another release.",
  },
  import_manifest_changed: {
    label: "Downloaded files changed",
    detail: "Retry the import to check them again.",
  },
  import_scope_unresolved: { label: "Episodes not matched", detail: "Confirm the episodes." },
  catalog_media_unavailable: {
    label: "Media unavailable",
    detail: "The library file is unavailable. Check the storage.",
  },
};

type SearchState = Explanation & { tone: RequestTone };

const searchStates: Record<string, SearchState> = {
  automatic_identity_check: { label: "Checking releases", detail: null, tone: "working" },
  automatic_identity_review: {
    label: "Choose a release",
    detail: "None could be confirmed automatically.",
    tone: "attention",
  },
  assistant_unavailable: {
    label: "Choose a release",
    detail: "AI is not available. Check Settings → AI.",
    tone: "attention",
  },
  assistant_limited: { label: "Waiting for AI", detail: "Usage limit reached.", tone: "blocked" },
  automatic_search_incomplete: { label: "Search incomplete", detail: null, tone: "blocked" },
  automatic_release_already_submitted: {
    label: "Every matching release was tried",
    detail: null,
    tone: "idle",
  },
  indexer_rate_limited: { label: "Indexer limit reached", detail: null, tone: "blocked" },
  indexer_unavailable: { label: "Indexer not responding", detail: null, tone: "blocked" },
  indexer_disabled: { label: "No indexer enabled", detail: null, tone: "blocked" },
  invalid_indexer_response: {
    label: "Indexer sent an unreadable answer",
    detail: null,
    tone: "blocked",
  },
  indexer_pagination_stalled: { label: "Indexer stopped answering", detail: null, tone: "blocked" },
  provider_unavailable: { label: "Indexer not responding", detail: null, tone: "blocked" },
  import_library_unavailable: { label: "Library offline", detail: null, tone: "blocked" },
  import_scope_unresolved: { label: "Episode list not available yet", detail: null, tone: "idle" },
  automatic_waiting_for_wanted_quality: {
    label: "Waiting for the wanted quality",
    detail: null,
    tone: "idle",
  },
};

export function requestAttentionReason(reason: string | null | undefined) {
  return attentionReasons[reason ?? ""] ?? null;
}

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
  const summary = activity.lastSearch;
  const found = summary
    ? summary.found === 0
      ? "Nothing found"
      : `${summary.found} found${summary.reason ? `, mostly: ${(releaseReasons[summary.reason] ?? summary.reason.replaceAll("_", " ")).toLowerCase()}` : ""}`
    : null;
  return [found, next ? `Next check ${next}` : null].filter(Boolean).join(". ") || null;
}

function waitingLabel(request: MediaRequest) {
  if (requestRelease(request)?.upcoming) return "Not released yet";
  const held = request.libraryLanguages ?? [];
  const wanted = (request.languages ?? []).filter((language) => !held.includes(language));
  if (held.length && wanted.length)
    return `Looking for ${wanted.map((language) => languageName(language) || language).join(", ")}`;
  const summary = request.episodeSummary;
  if (!summary || summary.available === 0) return "No matching release yet";
  const missing = summary.released - summary.available;
  if (missing <= 0) return "Waiting for new episodes";
  return `Looking for ${missing} missing ${missing === 1 ? "episode" : "episodes"}`;
}

const base = { detail: null, percentage: null };

function queuedProgress(download: MediaRequest["download"]): RequestProgress {
  const progress = { ...base, step: 1 };
  if (download?.waiting === "disk_space")
    return { ...progress, label: "Waiting for disk space", tone: "blocked" };
  if (download?.waiting === "connection")
    return { ...progress, label: "Reconnecting", tone: "blocked" };
  const ahead = download?.ahead;
  if (ahead === 0) return { ...progress, label: "Up next", tone: "queued" };
  return {
    ...progress,
    label: "Waiting in line",
    detail: ahead ? `${ahead} ${ahead === 1 ? "download" : "downloads"} ahead` : null,
    tone: "queued",
  };
}

function downloadProgress(request: MediaRequest): RequestProgress {
  const download = request.download;
  if (download?.status === "queued") return queuedProgress(download);
  if (request.reason === "download_post_processing" || download?.status === "post_processing")
    return { ...base, step: 1, label: "Unpacking", tone: "working" };
  const percentage = download?.percentage ?? null;
  if (request.reason === "download_paused" || download?.status === "paused")
    return { ...base, step: 1, label: "Paused", percentage, tone: "paused" };
  return { ...base, step: 1, label: "Downloading", percentage, tone: "active" };
}

function searchProgress(request: MediaRequest): RequestProgress {
  const progress = { ...base, step: 0 };
  if (request.submissionPending)
    return { ...progress, step: 1, label: "Sending to downloader", tone: "working" };
  if (request.reason === "library_folder_unavailable")
    return {
      ...progress,
      label: "No library folder",
      detail: "Add one in Settings → Libraries.",
      tone: "blocked",
    };
  if (request.activity?.searching)
    return {
      ...progress,
      label:
        request.reason === "download_retry"
          ? "Trying another release"
          : request.reason === "automatic_retry"
            ? "Trying again"
            : "Searching",
      tone: "working",
    };
  const next = when(request.activity?.nextSearchAt);
  const error = request.activity?.monitorError;
  if (error) {
    const state = searchStates[error] ?? { label: "Search problem", detail: null, tone: "blocked" };
    return {
      ...progress,
      label: state.label,
      detail: [state.detail, next ? `Next check ${next}` : null].filter(Boolean).join(" ") || null,
      tone: state.tone,
    };
  }
  if (request.activity?.lastSearchAt)
    return {
      ...progress,
      label: waitingLabel(request),
      detail: searchSummary(request.activity, next),
      tone: "idle",
    };
  if (request.automaticAcquisition) return { ...progress, label: "Searching", tone: "working" };
  return { ...progress, label: "Waiting to search", tone: "idle" };
}

function attentionProgress(request: MediaRequest): RequestProgress {
  const step = request.reason?.startsWith("import_") ? 2 : request.download ? 1 : 0;
  if (request.reason === "import_quality_check")
    return { ...base, step: 2, label: "Checking files", tone: "working" };
  const reason = requestAttentionReason(request.reason);
  const retry = when(request.retryAt);
  if (retry)
    return {
      ...base,
      step,
      label: reason?.label ?? "Trying again soon",
      detail: `Trying again ${retry}`,
      tone: "blocked",
    };
  return {
    ...base,
    step,
    label: reason?.label ?? "Needs attention",
    detail: reason?.detail ?? null,
    tone: "attention",
  };
}

function readyLabel(kind: string) {
  if (isBookKind(kind)) return "Ready to read";
  return kind === "music" ? "Ready to listen" : "Ready to watch";
}

export function requestProgress(request: MediaRequest): RequestProgress {
  const library = request.download?.library ?? request.activity?.targetLibrary ?? null;
  if (request.reason === "catalog_media_unavailable")
    return {
      ...base,
      step: 2,
      ...attentionReasons.catalog_media_unavailable!,
      tone: "attention",
    };
  switch (request.status) {
    case "awaiting_approval":
      return { ...base, step: 0, label: "Waiting for approval", tone: "idle" };
    case "monitoring":
      return searchProgress(request);
    case "selected":
      return { ...base, step: 1, label: "Sending to downloader", tone: "working" };
    case "submitted":
      return queuedProgress(request.download);
    case "downloading":
      return downloadProgress(request);
    case "validating":
      return { ...base, step: 2, label: "Checking files", tone: "working" };
    case "importing":
      return {
        ...base,
        step: 2,
        label: library ? `Moving to ${library}` : "Moving to library",
        tone: "working",
      };
    case "available":
      return { ...base, step: 3, label: readyLabel(request.kind), tone: "done" };
    case "needs_attention":
      return attentionProgress(request);
    case "rejected":
      return { ...base, step: 0, label: "Rejected", tone: "idle" };
    case "cancelled":
      return { ...base, step: 0, label: "Cancelled", tone: "idle" };
    default:
      return { ...base, step: 0, label: request.status.replaceAll("_", " "), tone: "idle" };
  }
}

const scoreLabels: Record<string, string> = {
  resolution_wanted: "Wanted quality",
  resolution_fallback: "Fallback quality",
  resolution_older_title: "Older title",
  resolution: "Resolution",
  resolution_unknown: "Unknown resolution",
  source: "Source",
  codec: "Video codec",
  audio: "Audio",
  bitrate_healthy: "Healthy bitrate",
  bitrate_starved: "Low bitrate",
  bitrate_high: "High bitrate",
  bitrate_excessive: "Oversized",
  language_requested: "Requested language",
  language_preferred: "Preferred language",
  language_dub_only: "Dub only",
  language_unknown: "Unknown language",
  low_quality_group: "Low-quality group",
  proper_or_repack: "Proper or repack",
  season_pack: "Season pack",
  season_pack_oversized: "Season pack for one episode",
  dolby_vision_without_hdr10: "Dolby Vision without HDR10",
  poor_audio_source: "Poor audio source",
  upscaled: "Upscaled",
  feature_original_audio: "Original audio",
  feature_hdr: "HDR",
  feature_surround_sound: "Surround sound",
  feature_bluray: "Blu-ray source",
  feature_hevc: "HEVC",
  feature_trusted_groups: "Trusted group",
  feature_uncensored: "Uncensored",
  feature_dual_audio: "Multiple languages",
  feature_dolby_vision: "Dolby Vision",
  feature_immersive_audio: "Atmos or DTS:X",
  feature_lossless_audio: "Lossless audio",
  feature_season_packs: "Season pack",
  feature_smaller_files: "Smaller file",
  feature_remux: "Remux",
  feature_av1: "AV1",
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
  if (traits.completeSeries) return "Complete series";
  if (traits.episodes.length > 1) return `${traits.episodes.length} episodes`;
  if (traits.season == null || traits.episodes.length) return null;
  return traits.lastSeason != null
    ? `Seasons ${traits.season}–${traits.lastSeason}`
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
  return request.assistant?.summary ?? null;
}
