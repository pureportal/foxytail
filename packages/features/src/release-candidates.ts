import type { ReleaseCandidate } from "@foxytail/contracts";
import { releaseReasons } from "./release-policy.ts";

const unremarkableReasons = new Set([
  "identity_requires_review",
  "provider_identity_matched",
  "title_year_matched",
  "title_author_matched",
  "title_matched",
  "preferred_book_format",
  "preferred_format",
  "preferred_language",
  "preferred_group",
]);

export function releaseReasonText(code: string) {
  return releaseReasons[code] ?? code.replaceAll("_", " ");
}

export function signedPoints(points: number) {
  return points > 0 ? `+${points}` : String(points);
}

export function releaseProblems(candidate: ReleaseCandidate) {
  return candidate.assessment.reasons.filter((code) => !unremarkableReasons.has(code));
}

const identityProblems = new Set([
  "title_mismatch",
  "year_mismatch",
  "provider_identity_mismatch",
  "season_mismatch",
  "episode_mismatch",
  "volume_mismatch",
  "category_mismatch",
]);

function distance(candidate: ReleaseCandidate) {
  if (candidate.assessment.eligible) return 0;
  return candidate.assessment.reasons.some((code) => identityProblems.has(code)) ? 2 : 1;
}

export function releaseSelectable(candidate: ReleaseCandidate) {
  return !candidate.assessment.reasons.includes("password_required");
}

export function rankReleaseCandidates(candidates: ReleaseCandidate[]) {
  return [...candidates].sort(
    (a, b) => distance(a) - distance(b) || b.assessment.score - a.assessment.score,
  );
}

export function rejectionSummary(ranked: ReleaseCandidate[]) {
  const counts = new Map<string, number>();
  for (const candidate of ranked) {
    if (candidate.assessment.eligible) continue;
    for (const code of releaseProblems(candidate)) counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}
