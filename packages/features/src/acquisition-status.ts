import type { Download, MediaRequest, components } from "@foxytail/contracts";

export function requestStatus(request: MediaRequest) {
  if (request.submission_pending) return "Preparing download";
  if (request.status === "selected") return "Queued";
  if (request.reason === "download_submitting") return "Submitting";
  if (request.reason === "submission_pending_reconciliation") return "Confirming submission";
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
