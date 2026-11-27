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

export function rankReleaseCandidates(candidates: ReleaseCandidate[]) {
  return [...candidates].sort(
    (a, b) =>
      Number(b.assessment.eligible) - Number(a.assessment.eligible) ||
      b.assessment.score - a.assessment.score,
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
