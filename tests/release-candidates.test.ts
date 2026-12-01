import type { ReleaseCandidate } from "@foxytail/contracts";
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  rankReleaseCandidates,
  rejectionSummary,
  releaseProblems,
  releaseSelectable,
  signedPoints,
} from "../packages/features/src/release-candidates.ts";

const candidate = (id: string, eligible: boolean, score: number, reasons: string[]) =>
  ({ id, assessment: { eligible, score, reasons } }) as unknown as ReleaseCandidate;

test("release candidates rank eligible releases first, then by score", () => {
  const ranked = rankReleaseCandidates([
    candidate("rejected", false, 90, []),
    candidate("low", true, 10, []),
    candidate("high", true, 40, []),
  ]);
  assert.deepEqual(
    ranked.map((entry) => entry.id),
    ["high", "low", "rejected"],
  );
});

test("rejected releases that only miss quality rank above ones for another title", () => {
  const ranked = rankReleaseCandidates([
    candidate("other title", false, 900, ["title_mismatch"]),
    candidate("dvdrip", false, 277, ["below_fallback_resolution"]),
    candidate("usable", true, 10, []),
  ]);
  assert.deepEqual(
    ranked.map((entry) => entry.id),
    ["usable", "dvdrip", "other title"],
  );
  assert.equal(
    releaseSelectable(candidate("dvdrip", false, 0, ["below_fallback_resolution"])),
    true,
  );
  assert.equal(releaseSelectable(candidate("locked", false, 0, ["password_required"])), false);
});

test("release problems hide matching reasons and summarize rejections", () => {
  const rejected = candidate("a", false, 0, ["title_matched", "too_small", "wrong_language"]);
  assert.deepEqual(releaseProblems(rejected), ["too_small", "wrong_language"]);
  assert.deepEqual(
    rejectionSummary([
      rejected,
      candidate("b", false, 0, ["too_small"]),
      candidate("c", true, 5, ["too_small"]),
    ]),
    [
      ["too_small", 2],
      ["wrong_language", 1],
    ],
  );
  assert.equal(signedPoints(5), "+5");
  assert.equal(signedPoints(-3), "-3");
  assert.equal(signedPoints(0), "0");
});
