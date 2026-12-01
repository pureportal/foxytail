import type { MediaRequest, ReleasePage } from "@foxytail/contracts";
import { requestRelease } from "./request-release.ts";

const automaticDeadEnds = new Set([
  "automatic_identity_review",
  "automatic_release_already_submitted",
]);

export function offersReleaseChoice(request: MediaRequest, now = new Date()) {
  if (request.status !== "monitoring" || request.submission_pending) return false;
  const activity = request.activity;
  if (!request.automatic_acquisition || !activity) return true;
  if (requestRelease(request, now)?.upcoming) return false;
  if (activity.searching) return false;
  if (automaticDeadEnds.has(activity.monitor_error ?? "")) return true;
  return activity.last_search?.usable === 0;
}

export function releaseSearchFresh(search: ReleasePage["search"], now = Date.now()) {
  return !!search && Date.parse(search.expires_at) > now;
}
