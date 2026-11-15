import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReleasePreferences, WantedVersions } from "@foxytail/contracts";
import {
  extraResolutions,
  featureDetails,
  heldVersions,
  movedFeature,
  parseWordList,
  toggledFeature,
  versionCategoryOf,
  wantedResolution,
  withVersion,
  withWanted,
} from "../packages/features/src/wanted.ts";

const preferences: ReleasePreferences = {
  features: [
    { feature: "hdr", wanted: true },
    { feature: "av1", wanted: false },
    { feature: "remux", wanted: false },
  ],
};

const versions: WantedVersions = {
  default: { wanted: 1080, fallback: 720, fallback_after_hours: 24 },
  anime: { wanted: 720, fallback: 480, fallback_after_hours: 0 },
};

test("dragging a feature moves it to the dropped position and keeps the rest in order", () => {
  const moved = movedFeature(preferences, 2, 0);
  assert.deepEqual(
    moved.features.map((choice) => choice.feature),
    ["remux", "hdr", "av1"],
  );
  assert.deepEqual(movedFeature(preferences, 0, 9).features.at(-1)?.feature, "hdr");
  assert.equal(movedFeature(preferences, 7, 0), preferences);
});

test("toggling a feature only changes whether it is wanted", () => {
  const toggled = toggledFeature(preferences, "av1", true);
  assert.deepEqual(
    toggled.features.map((choice) => [choice.feature, choice.wanted]),
    [
      ["hdr", true],
      ["av1", true],
      ["remux", false],
    ],
  );
});

test("lowering the wanted quality never leaves the fallback above it", () => {
  assert.deepEqual(withWanted(versions.default, 720), {
    wanted: 720,
    fallback: 720,
    fallback_after_hours: 24,
  });
  assert.deepEqual(withWanted(versions.default, 2160).fallback, 720);
  assert.equal(withVersion(versions, "anime", null).anime, null);
});

test("categories map discover kinds and fall back to the default versions", () => {
  assert.equal(versionCategoryOf("anime_movie"), "anime");
  assert.equal(versionCategoryOf("books"), null);
  assert.equal(wantedResolution(versions, "movie"), 1080);
  assert.equal(wantedResolution(versions, "anime"), 720);
  assert.equal(wantedResolution(versions, "music"), null);
});

test("extra versions skip resolutions already held or requested", () => {
  const held = heldVersions([2160, 1440, 1080, 1080]);
  assert.deepEqual(
    held.map((version) => version.resolution),
    [2160, 1080],
  );
  assert.deepEqual(extraResolutions(held), [720, 480]);
  assert.deepEqual(
    extraResolutions([{ resolution: 720, held: false, request: null }]),
    [2160, 1080, 480],
  );
});

test("every feature explains itself and word lists ignore empty entries", () => {
  for (const details of Object.values(featureDetails)) {
    assert.ok(details.label);
    assert.ok(details.hint);
  }
  assert.deepEqual(parseWordList(" TEAM, , GRP "), ["TEAM", "GRP"]);
});
