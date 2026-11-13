import type { Download, MediaRequest, components } from "@foxytail/contracts";
import { formatBytes } from "./request-progress.ts";

export function requestStatus(request: MediaRequest) {
  if (request.submission_pending) return "Preparing download";
  if (request.status === "selected") return "Queued";
  if (request.reason === "download_submitting") return "Submitting";
  if (request.reason === "catalog_media_unavailable") return "Media unavailable";
  return request.status.replaceAll("_", " ");
}

export const requestGroupLabels = {
  approval: "Awaiting approval",
  active: "In progress",
  attention: "Needs attention",
  available: "Available",
  closed: "Closed",
} as const;
export type RequestGroup = keyof typeof requestGroupLabels;

export function requestGroup(request: MediaRequest): RequestGroup {
  switch (request.status) {
    case "awaiting_approval":
      return "approval";
    case "needs_attention":
      return "attention";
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

export function downloadSpeed(downloads: Download[]) {
  return formatSpeed(downloads.reduce((total, download) => total + (download.speed ?? 0), 0));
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
