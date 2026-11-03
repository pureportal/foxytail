import assert from "node:assert/strict";
import test from "node:test";
import type { ReleasePolicy } from "@foxytail/contracts";
import {
  blankCondition,
  namingProblemText,
  parseReleaseLines,
  parseWordList,
  preferenceCategories,
  preferenceOf,
  profileSummary,
  ruleOperators,
  ruleReason,
  withConditionField,
  withPreference,
} from "../packages/features/src/decision-profiles.ts";

const policy = (value: object) => value as unknown as ReleasePolicy;
const extras = preferenceCategories.find((category) => category.key === "extras")!;
const codec = preferenceCategories.find((category) => category.key === "codec")!;

test("preferences store only what differs from the built-in decision", () => {
  const base = policy({});
  assert.equal(preferenceOf(base, extras, "hardcoded"), "block");
  assert.equal(preferenceOf(base, codec, "hevc"), "neutral");
  const relaxed = withPreference(base, extras, "hardcoded", "neutral");
  assert.deepEqual(relaxed.preferences.extras, { hardcoded: "neutral" });
  assert.equal(preferenceOf(relaxed, extras, "hardcoded"), "neutral");
  const restored = withPreference(relaxed, extras, "hardcoded", "block");
  assert.deepEqual(restored.preferences.extras, {});
  const preferred = withPreference(base, codec, "hevc", "prefer");
  assert.deepEqual(preferred.preferences.codec, { hevc: "prefer" });
});

test("rule conditions only offer comparisons their field supports", () => {
  assert.deepEqual(ruleOperators("size_gb"), ["at_least", "at_most"]);
  assert.deepEqual(ruleOperators("source"), ["is", "is_not"]);
  assert.ok(ruleOperators("title").includes("matches"));
  const moved = withConditionField(blankCondition(), "source");
  assert.equal(moved.operator, "is");
  assert.equal(moved.value, "remux");
  const numeric = withConditionField(moved, "age_hours");
  assert.equal(numeric.operator, "at_least");
  assert.equal(numeric.value, "");
});

test("release names may carry a size", () => {
  assert.deepEqual(parseReleaseLines("A.Release\n\n  B.Release | 12,5 GB \nC-D | 3"), [
    { title: "A.Release" },
    { title: "B.Release", size_gb: 12.5 },
    { title: "C-D", size_gb: 3 },
  ]);
  assert.deepEqual(parseReleaseLines("  \n"), []);
});

test("profile text stays short and readable", () => {
  assert.equal(
    profileSummary(policy({ tier: "best", target_resolution: 2160, language: "de" })),
    "Best quality · 4K · German",
  );
  assert.equal(profileSummary(policy({ tier: "compact" })), "Smaller files");
  assert.deepEqual(parseWordList(" a, ,b c,"), ["a", "b c"]);
  assert.equal(ruleReason("rule_rejected:No AI"), "Rejected by rule: No AI");
  assert.equal(ruleReason("title_mismatch"), null);
});

test("naming problems explain how to recover", () => {
  assert.match(namingProblemText.unknown_token!("nope"), /\{nope\}/);
  assert.match(namingProblemText.missing_token!("episodes"), /\{episodes\}/);
  assert.match(namingProblemText.missing_token!("title"), /\{title\}/);
  assert.match(namingProblemText.invalid_padding!("x"), /\{season:00\}/);
});
