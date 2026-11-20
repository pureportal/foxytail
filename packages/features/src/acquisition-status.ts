import type { Download, MediaRequest, components } from "@foxytail/contracts";
import { formatBytes, requestProgress, type RequestProgress } from "./request-progress.ts";

export function requestStatus(request: MediaRequest) {
  if (request.submission_pending) return "Preparing download";
  if (request.status === "selected") return "Queued";
  if (request.reason === "download_submitting") return "Submitting";
  if (request.reason === "catalog_media_unavailable") return "Media unavailable";
  return request.status.replaceAll("_", " ");
}

export const requestGroupLabels = {
  attention: "Needs attention",
  active: "In progress",
  approval: "Awaiting approval",
  waiting: "Waiting",
  available: "Available",
  closed: "Closed",
} as const;
export type RequestGroup = keyof typeof requestGroupLabels;
export const openRequestGroups: readonly RequestGroup[] = [
  "attention",
  "active",
  "approval",
  "waiting",
];

export const requestKindLabels: Record<string, string> = {
  movie: "Movies",
  series: "Series",
  anime: "Anime",
  music: "Music",
  book: "Books",
  children: "Children's books",
  comic: "Comics",
  manga: "Manga",
  adult: "Protected",
};

export function requestGroup(request: MediaRequest): RequestGroup {
  switch (request.status) {
    case "awaiting_approval":
      return "approval";
    case "needs_attention":
      return request.retry_at || request.reason === "import_quality_check"
        ? "waiting"
        : "attention";
    case "monitoring":
      return "waiting";
    case "available":
      return "available";
    case "cancelled":
    case "rejected":
      return "closed";
    default:
      return "active";
  }
}

export function downloadStatus(download: Download) {
  if (download.stale) return "Status unavailable";
  return (
    (
      {
        validating: "Verifying files",
        importing: "Importing",
        imported: "Available",
        needs_attention: "Import failed",
      } as Record<string, string>
    )[download.import_state ?? ""] ?? download.status
  );
}

export type DownloadTone =
  | "active"
  | "processing"
  | "paused"
  | "waiting"
  | "done"
  | "failed"
  | "stale";

const importTones: Record<string, DownloadTone> = {
  validating: "processing",
  importing: "processing",
  imported: "done",
  available: "done",
  needs_attention: "failed",
  missing: "failed",
};

const statusTones: Record<string, DownloadTone> = {
  Downloading: "active",
  Paused: "paused",
  Queued: "waiting",
  Completed: "done",
  Failed: "failed",
  Deleted: "waiting",
  Missing: "failed",
};

export function downloadTone(download: Download): DownloadTone {
  if (download.stale) return "stale";
  return importTones[download.import_state ?? ""] ?? statusTones[download.status] ?? "processing";
}

export function requestScopeLabel(scope: MediaRequest["scope"]) {
  if (scope.type === "title") return null;
  if (scope.type === "absolute_episode") return `Episode ${scope.episode}`;
  const season = scope.season === 0 ? "Specials" : `Season ${scope.season}`;
  return scope.type === "season" ? season : `${season} · Episode ${scope.episode}`;
}

export function formatSpeed(bytesPerSecond: number | null | undefined) {
  if (!bytesPerSecond || bytesPerSecond < 1_000) return null;
  const megabytes = bytesPerSecond / 1_000_000;
  return megabytes >= 1
    ? `${megabytes.toFixed(megabytes >= 100 ? 0 : 1)} MB/s`
    : `${Math.round(bytesPerSecond / 1_000)} KB/s`;
}

export function formatRemaining(seconds: number) {
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  if (seconds < 60) return "under a minute";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return rest ? `${hours} h ${rest} min` : `${hours} h`;
}

export function downloadDetails(download: Download) {
  const details: string[] = [];
  if (download.stale) return details;
  const size = download.size ?? 0;
  const downloaded = Math.min(download.downloaded ?? 0, size);
  if (size && download.status !== "Completed" && downloaded > 0)
    details.push(`${formatBytes(downloaded)} of ${formatBytes(size)}`);
  else if (size) details.push(formatBytes(size) ?? "");
  const speed = formatSpeed(download.speed);
  if (speed) {
    details.push(speed);
    const remaining = formatRemaining((size - downloaded) / (download.speed ?? 1));
    if (remaining) details.push(`${remaining} left`);
  }
  return details.filter(Boolean);
}

export function requestTransfer(download: MediaRequest["download"]) {
  if (!download) return [];
  const size = download.size || download.release_size || 0;
  const downloaded = Math.min(download.downloaded ?? 0, size);
  const facts: string[] = [];
  if (size && downloaded) facts.push(`${formatBytes(downloaded)} of ${formatBytes(size)}`);
  const speed = formatSpeed(download.speed);
  if (speed && download.speed) {
    facts.push(speed);
    const remaining = formatRemaining((size - downloaded) / download.speed);
    if (remaining) facts.push(`${remaining} left`);
  }
  return facts;
}

export type DownloadActivity = {
  current: { request: MediaRequest; progress: RequestProgress }[];
  queued: number;
  blocked: { label: string; count: number } | null;
};

export function downloadActivity(requests: MediaRequest[]): DownloadActivity {
  const downloads = requests
    .filter((request) => ["submitted", "downloading"].includes(request.status))
    .map((request) => ({ request, progress: requestProgress(request) }));
  const blocked = downloads.filter(({ progress }) => progress.tone === "blocked");
  return {
    current: downloads.filter(({ progress }) => !["queued", "blocked"].includes(progress.tone)),
    queued: downloads.filter(({ progress }) => progress.tone === "queued").length,
    blocked: blocked.length ? { label: blocked[0]!.progress.label, count: blocked.length } : null,
  };
}

export function downloadSpeed(downloads: Download[]) {
  return formatSpeed(downloads.reduce((total, download) => total + (download.speed ?? 0), 0));
}

export function downloadsRemaining(downloads: Download[]) {
  const active = downloads.filter((download) => !download.stale && (download.speed ?? 0) > 0);
  const speed = active.reduce((total, download) => total + (download.speed ?? 0), 0);
  const bytes = active.reduce(
    (total, download) => total + Math.max(0, (download.size ?? 0) - (download.downloaded ?? 0)),
    0,
  );
  return speed > 0 ? formatRemaining(bytes / speed) : null;
}

export function submissionStatus(submission: components["schemas"]["SubmissionStatus"]) {
  return (
    (
      {
        pending_submission: "Queued",
        submitting: "Submitting",
        submission_unknown: "Confirming submission",
        needs_attention: "Needs attention",
        missing: "Unconfirmed",
      } as Record<string, string>
    )[submission.status] ?? submission.status
  );
}
