import type { MediaRequest, ReleasePage } from "@foxytail/contracts";
import { requestRelease } from "./request-release.ts";

const automaticDeadEnds = new Set([
  "assistant_limited",
  "assistant_unavailable",
  "automatic_identity_review",
  "automatic_release_already_submitted",
]);

export function offersReleaseChoice(request: MediaRequest, now = new Date()) {
  if (request.status !== "monitoring") return false;
  if (request.submissionPending) return Boolean(request.submissionOperationId);
  const activity = request.activity;
  if (!request.automaticAcquisition || !activity) return true;
  if (requestRelease(request, now)?.upcoming) return false;
  if (activity.searching) return false;
  if (automaticDeadEnds.has(activity.monitorError ?? "")) return true;
  return activity.lastSearch?.usable === 0;
}

export function releaseSearchFresh(search: ReleasePage["search"], now = Date.now()) {
  return !!search && Date.parse(search.expiresAt) > now;
}
