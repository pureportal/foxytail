import assert from "node:assert/strict";
import test from "node:test";
import {
  bufferConfiguration,
  defaultPlayerPreferences,
  languageCategory,
  parsePlayerPreferences,
  parseTitleTracks,
  pictureFilter,
  savedSubtitleDelay,
  withTitleTracks,
} from "../apps/web/src/playerPreferences.ts";

test("player preferences reject invalid storage values and constrain buffer memory", () => {
  assert.deepEqual(
    parsePlayerPreferences({
      subtitleSize: -100,
      subtitlePosition: "outside",
      bufferAhead: Infinity,
      bufferBehind: 999999,
    }),
    defaultPlayerPreferences,
  );
  const settings = parsePlayerPreferences({
    subtitleSize: 150,
    subtitlePosition: "top",
    subtitleStyle: "box",
    subtitleColor: "yellow",
    bufferAhead: 120,
    bufferBehind: 0,
  });
  assert.equal(settings.subtitlePosition, "top");
  assert.equal(settings.subtitleSize, 150);
  assert.deepEqual(bufferConfiguration(settings), {
    manifest: {
      defaultPresentationDelay: 6,
      hls: { sequenceMode: false, ignoreManifestTimestampsInSegmentsMode: true },
    },
    streaming: {
      bufferingGoal: 120,
      bufferBehind: 0,
      rebufferingGoal: 2,
      retryParameters: { maxAttempts: 6, baseDelay: 500, backoffFactor: 2 },
    },
  });
  assert.deepEqual(parsePlayerPreferences(null), defaultPlayerPreferences);
});

test("picture adjustments and volume boost accept only offered values", () => {
  const invalid = parsePlayerPreferences({
    brightness: 500,
    contrast: 103,
    saturation: "120",
    volumeBoost: 900,
  });
  assert.equal(pictureFilter(invalid), undefined);
  assert.equal(invalid.volumeBoost, 100);
  const adjusted = parsePlayerPreferences({ brightness: 120, saturation: 50, volumeBoost: 200 });
  assert.equal(adjusted.volumeBoost, 200);
  assert.equal(pictureFilter(adjusted), "brightness(120%) contrast(100%) saturate(50%)");
});

test("title track choices merge, stay bounded and survive damaged storage", () => {
  assert.deepEqual(parseTitleTracks("not json"), {});
  assert.deepEqual(parseTitleTracks("[1]"), {});
  const first = withTitleTracks({}, "a", { audioLanguage: "jpn" });
  assert.deepEqual(withTitleTracks(first, "a", { subtitleLanguage: "" }), {
    a: { audioLanguage: "jpn", subtitleLanguage: "" },
  });
  let many = first;
  for (let index = 0; index < 250; index++)
    many = withTitleTracks(many, `title-${index}`, { audioLanguage: "ger" });
  assert.equal(Object.keys(many).length, 200);
  assert.equal(many.a, undefined);
  assert.ok(many["title-249"]);
});

test("device playback defaults and remembered subtitle timing accept only valid values", () => {
  const saved = parsePlayerPreferences({ maxQuality: 720, skipIntros: true });
  assert.equal(saved.maxQuality, 720);
  assert.equal(saved.skipIntros, true);
  const invalid = parsePlayerPreferences({ maxQuality: 721, skipIntros: 1 });
  assert.equal(invalid.maxQuality, 0);
  assert.equal(invalid.skipIntros, false);
  assert.equal(savedSubtitleDelay({ subtitleDelay: -300 }), -300);
  assert.equal(savedSubtitleDelay({ subtitleDelay: 9000000 }), 0);
  assert.equal(savedSubtitleDelay(undefined), 0);
  assert.equal(
    savedSubtitleDelay(JSON.parse('{"subtitleDelay":"200"}') as { subtitleDelay: number }),
    0,
  );
});

test("listening and viewing choices persist only with valid values", () => {
  const saved = parsePlayerPreferences({
    volume: 0.35,
    muted: true,
    fit: "cover",
    nightMode: true,
    autoplayNext: false,
    subtitleColor: "cyan",
  });
  assert.equal(saved.volume, 0.35);
  assert.equal(saved.muted, true);
  assert.equal(saved.fit, "cover");
  assert.equal(saved.nightMode, true);
  assert.equal(saved.autoplayNext, false);
  assert.equal(saved.subtitleColor, "cyan");
  assert.deepEqual(
    parsePlayerPreferences({
      volume: 4,
      muted: "yes",
      languages: { movies: { audioLanguage: 3, subtitleLanguage: "x".repeat(33) }, anime: "ja" },
      fit: "stretch-ish",
      nightMode: 1,
      autoplayNext: "no",
    }),
    defaultPlayerPreferences,
  );
});

test("languages default per category and accept overrides", () => {
  assert.deepEqual(defaultPlayerPreferences.languages, {
    movies: { audioLanguage: "en", subtitleLanguage: "", forcedSubtitles: false },
    series: { audioLanguage: "en", subtitleLanguage: "", forcedSubtitles: false },
    anime: { audioLanguage: "ja", subtitleLanguage: "en", forcedSubtitles: true },
  });
  const saved = parsePlayerPreferences({
    languages: { anime: { audioLanguage: "de", subtitleLanguage: "", forcedSubtitles: false } },
  });
  assert.deepEqual(saved.languages.anime, {
    audioLanguage: "de",
    subtitleLanguage: "",
    forcedSubtitles: false,
  });
  assert.deepEqual(saved.languages.movies, defaultPlayerPreferences.languages.movies);
  assert.equal(languageCategory({ kind: "movie", category: "standard" }), "movies");
  assert.equal(languageCategory({ kind: "movie", category: "anime" }), "anime");
  assert.equal(languageCategory({ kind: "series", category: "standard" }), "series");
  assert.equal(languageCategory({ kind: "anime", category: "anime" }), "anime");
});
