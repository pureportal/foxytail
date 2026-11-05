import assert from "node:assert/strict";
import test from "node:test";
import type { FileTracks, Track } from "@foxytail/contracts";
import {
  audioTrackLabel,
  creditsChapter,
  currentChapter,
  episodeLabel,
  languageName,
  languageOptions,
  languageTag,
  mediaFormats,
  parseTimestamp,
  preferredTracks,
  qualityLimit,
  qualityOptions,
  sidecarLabel,
  skipLabel,
  skippableChapter,
  subtitleTrackLabel,
  trackLanguages,
  versionLabel,
  videoTrackLabel,
} from "../packages/features/src/playback-tracks.ts";
import {
  crewByRole,
  fileSizeLabel,
  releaseDateLabel,
  runtimeLabel,
} from "../packages/features/src/title-details.ts";
import { subtitleFileToVtt } from "../apps/web/src/subtitleFiles.ts";

function track(values: Partial<Track> & Pick<Track, "index" | "kind" | "codec">): Track {
  return {
    default: false,
    forced: false,
    hearing_impaired: false,
    visual_impaired: false,
    commentary: false,
    selectable: true,
    dolby_vision: false,
    ...values,
  };
}

function file(tracks: Track[], sidecars: FileTracks["sidecars"] = []): FileTracks {
  return {
    file_id: "file",
    fingerprint: "hash",
    container: "matroska",
    bitrate: 12_400_000,
    tracks,
    sidecars,
    chapters: [],
  };
}

test("forced subtitles in the spoken language turn on unless the title has them off", () => {
  const source = file([
    track({ index: 0, kind: "video", codec: "h264" }),
    track({ index: 1, kind: "audio", codec: "aac", language: "eng", default: true }),
    track({ index: 2, kind: "audio", codec: "aac", language: "ger" }),
    track({ index: 3, kind: "subtitle", codec: "subrip", language: "eng" }),
    track({ index: 4, kind: "subtitle", codec: "subrip", language: "eng", forced: true }),
    track({ index: 5, kind: "subtitle", codec: "subrip", language: "ger", forced: true }),
    track({
      index: 6,
      kind: "subtitle",
      codec: "hdmv_pgs_subtitle",
      language: "fre",
      forced: true,
    }),
  ]);
  assert.deepEqual(preferredTracks(source, { audioLanguage: "", subtitleLanguage: "" }), {
    subtitle_track: 4,
  });
  assert.deepEqual(preferredTracks(source, { audioLanguage: "de", subtitleLanguage: "" }), {
    audio_track: 2,
    subtitle_track: 5,
  });
  assert.deepEqual(
    preferredTracks(source, { audioLanguage: "", subtitleLanguage: "", forcedSubtitles: false }),
    {},
  );
  assert.deepEqual(preferredTracks(source, { audioLanguage: "", subtitleLanguage: "en" }), {
    subtitle_track: 3,
  });
  assert.deepEqual(preferredTracks(source, { audioLanguage: "fr", subtitleLanguage: "" }), {
    subtitle_track: 4,
  });
});

test("local subtitle files convert to WebVTT and reject unusable input", () => {
  const encode = (text: string) => new TextEncoder().encode(text);
  assert.equal(
    subtitleFileToVtt("movie.SRT", encode("\uFEFF1\r\n00:00:01,500 --> 00:00:02,000\r\nHello\r\n")),
    "WEBVTT\n\n1\n00:00:01.500 --> 00:00:02.000\nHello\n",
  );
  assert.equal(
    subtitleFileToVtt("short.srt", encode("1:02:03,5 --> 1:02:04,25\nHi")),
    "WEBVTT\n\n01:02:03.500 --> 01:02:04.250\nHi",
  );
  const latin = subtitleFileToVtt(
    "latin.srt",
    new Uint8Array([...encode("00:00:01,000 --> 00:00:02,000\nF"), 0xfc, ...encode("r")]),
  );
  assert.ok(latin.endsWith("Für"));
  assert.ok(subtitleFileToVtt("a.vtt", encode("WEBVTT\n\n")).startsWith("WEBVTT"));
  assert.throws(() => subtitleFileToVtt("a.txt", encode("x")), /SRT, WebVTT, ASS or SSA/);
  assert.throws(() => subtitleFileToVtt("a.vtt", encode("nope")), /damaged/);
  assert.throws(() => subtitleFileToVtt("a.srt", encode("nope")), /no subtitles/);
  assert.throws(() => subtitleFileToVtt("a.srt", new Uint8Array(9 * 1024 * 1024)), /too large/);
});

test("language codes in two-letter, bibliographic and terminology forms compare equally", () => {
  for (const code of ["de", "deu", "ger"]) {
    assert.equal(languageTag(code), "de");
    assert.equal(languageName(code), "German");
  }
  assert.equal(languageTag("und"), "");
  assert.equal(languageName("und"), "");
  assert.equal(languageName(null), "");
  assert.equal(languageName("xx-not-a-language-tag"), "xx-not-a-language-tag");
});

test("track labels name languages, layouts, codecs and accessibility", () => {
  assert.deepEqual(
    audioTrackLabel(
      track({ index: 1, kind: "audio", codec: "eac3", language: "eng", channels: 6 }),
      0,
    ),
    { name: "English", detail: "5.1 · Dolby Digital+" },
  );
  assert.deepEqual(
    audioTrackLabel(
      track({
        index: 2,
        kind: "audio",
        codec: "aac",
        language: "eng",
        title: "Director",
        commentary: true,
        channels: 2,
      }),
      1,
    ),
    { name: "English", detail: "Director · Commentary · Stereo · AAC" },
  );
  assert.equal(
    audioTrackLabel(track({ index: 3, kind: "audio", codec: "aac" }), 1).name,
    "Track 2",
  );
  assert.deepEqual(
    subtitleTrackLabel(
      track({ index: 4, kind: "subtitle", codec: "ass", language: "jpn", forced: true }),
      0,
    ),
    { name: "Japanese", detail: "Forced · ASS" },
  );
  assert.deepEqual(
    sidecarLabel({
      id: "side",
      codec: "subrip",
      language: "es",
      title: "Film.es.sdh.srt",
      default: false,
      forced: false,
      hearing_impaired: true,
      selectable: true,
    }),
    { name: "Spanish", detail: "Film.es.sdh.srt · SDH" },
  );
  assert.deepEqual(
    videoTrackLabel(
      track({
        index: 0,
        kind: "video",
        codec: "hevc",
        width: 3840,
        height: 1608,
        frame_rate: 23.976023976,
        color_transfer: "smpte2084",
      }),
      0,
    ),
    { name: "4K", detail: "HEVC · HDR10 · 23.976 fps" },
  );
  assert.equal(
    versionLabel(
      file([track({ index: 0, kind: "video", codec: "h264", width: 1920, height: 800 })]),
    ),
    "1080p · H.264 · 12.4 Mbps",
  );
});

test("preferred languages pick main tracks and avoid commentary, forced and bitmap captions", () => {
  const source = file(
    [
      track({ index: 0, kind: "video", codec: "h264" }),
      track({ index: 1, kind: "audio", codec: "aac", language: "eng", default: true }),
      track({ index: 2, kind: "audio", codec: "aac", language: "ger", commentary: true }),
      track({ index: 3, kind: "audio", codec: "ac3", language: "deu" }),
      track({ index: 4, kind: "subtitle", codec: "hdmv_pgs_subtitle", language: "ger" }),
      track({ index: 5, kind: "subtitle", codec: "subrip", language: "deu", forced: true }),
      track({ index: 6, kind: "subtitle", codec: "subrip", language: "ger" }),
      track({ index: 7, kind: "subtitle", codec: "hdmv_pgs_subtitle", language: "fra" }),
      track({ index: 8, kind: "subtitle", codec: "eia_608", language: "ita", selectable: false }),
    ],
    [
      {
        id: "spanish",
        codec: "subrip",
        language: "es",
        title: "Film.es.srt",
        default: false,
        forced: false,
        hearing_impaired: false,
        selectable: true,
      },
    ],
  );
  assert.deepEqual(preferredTracks(source, { audioLanguage: "", subtitleLanguage: "" }), {});
  assert.deepEqual(preferredTracks(source, { audioLanguage: "de", subtitleLanguage: "de" }), {
    audio_track: 3,
    subtitle_track: 6,
  });
  assert.deepEqual(preferredTracks(source, { audioLanguage: "", subtitleLanguage: "spa" }), {
    subtitle_file_id: "spanish",
  });
  assert.deepEqual(preferredTracks(source, { audioLanguage: "", subtitleLanguage: "fr" }), {});
  assert.deepEqual(preferredTracks(source, { audioLanguage: "kor", subtitleLanguage: "it" }), {});
});

test("quality steps stop below the source height", () => {
  assert.deepEqual(
    qualityOptions(track({ index: 0, kind: "video", codec: "h264", height: 1080 })).map(
      (option) => option.height,
    ),
    [720, 480, 360],
  );
  assert.deepEqual(qualityOptions(undefined), []);
});

test("chapter names identify parts worth skipping and credits", () => {
  const chapters = [
    { index: 0, start: 0, end: 60, title: "Opening" },
    { index: 1, start: 60, end: 600, title: "Part A" },
    { index: 2, start: 600, end: 660, title: "Ending" },
  ];
  assert.equal(currentChapter(chapters, 30)?.index, 0);
  assert.equal(currentChapter(chapters, 60)?.index, 1);
  assert.equal(currentChapter(chapters, 660), undefined);
  assert.equal(skippableChapter(chapters[0]), true);
  assert.equal(skippableChapter(chapters[1]), false);
  assert.equal(creditsChapter(chapters[2]), true);
  assert.equal(creditsChapter(chapters[1]), false);
  assert.equal(skippableChapter({ index: 0, start: 0, end: 1, title: "The opening move" }), false);
});

test("typed playback times accept minutes and clock formats", () => {
  assert.equal(parseTimestamp("45"), 2700);
  assert.equal(parseTimestamp(" 1:30 "), 90);
  assert.equal(parseTimestamp("90:30"), 5430);
  assert.equal(parseTimestamp("1:23:45"), 5025);
  for (const invalid of ["", "soon", "1:75", "1:60:00", "-1", "1:2:3:4"])
    assert.equal(parseTimestamp(invalid), null);
});

test("skip actions name the part being skipped and keep final credits playable", () => {
  const chapter = (title: string, end = 100) => ({ index: 0, start: 0, end, title });
  assert.equal(skipLabel(chapter("Recap"), 1000), "Skip recap");
  assert.equal(skipLabel(chapter("Previously on"), 1000), "Skip recap");
  assert.equal(skipLabel(chapter("Opening"), 1000), "Skip intro");
  assert.equal(skipLabel(chapter("End credits"), 1000), "Skip credits");
  assert.equal(skipLabel(chapter("End credits", 1000), 1000), null);
  assert.equal(skipLabel(chapter("Part one"), 1000), null);
  assert.equal(skipLabel(undefined, 1000), null);
});

test("a device quality limit applies only to sources above it", () => {
  const video = track({ index: 0, kind: "video", codec: "h264", width: 1920, height: 1080 });
  assert.equal(qualityLimit(video, 720)?.max_height, 720);
  assert.equal(qualityLimit(video, 1080), null);
  assert.equal(qualityLimit(video, 2160), null);
  assert.equal(qualityLimit(video, 0), null);
  assert.equal(qualityLimit(undefined, 720), null);
});

test("episode labels use the numbering a title has", () => {
  assert.equal(episodeLabel({ season: 1, number: 3, title: "Pilot" }), "S01E03 · Pilot");
  assert.equal(episodeLabel({ absolute_number: 120, title: "Finale" }), "Episode 120 · Finale");
  assert.equal(episodeLabel({ season: 2, number: 10 }), "S02E10");
  assert.equal(episodeLabel({ title: "Special" }), "Special");
});

test("language choices keep a saved uncommon language selectable", () => {
  const common = languageOptions("eng");
  assert.equal(common.filter(({ tag }) => tag === "en").length, 1);
  assert.equal(common[0]?.name, "Arabic");
  assert.ok(languageOptions("gsw").some(({ tag }) => tag === "gsw"));
});

test("styled subtitle files convert to plain timed lines", () => {
  const vtt = subtitleFileToVtt(
    "styled.ass",
    new TextEncoder().encode(
      [
        "[Script Info]",
        "[Events]",
        "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
        "Dialogue: 0,0:00:05.50,0:00:06.00,Main,,0,0,0,,{\\i1}Later{\\i0}\\Nline, <with> & comma",
        "Dialogue: 0,0:00:01.00,0:00:02.00,Main,,0,0,0,,Earlier",
        "Dialogue: 0,0:00:03.00,0:00:04.00,Main,,0,0,0,,{\\p1}m 0 0 l 1 1{\\p0}",
      ].join("\r\n"),
    ),
  );
  assert.equal(
    vtt,
    "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nEarlier\n\n00:00:05.500 --> 00:00:06.000\nLater\nline, &lt;with&gt; &amp; comma\n",
  );
  assert.throws(
    () => subtitleFileToVtt("empty.ssa", new TextEncoder().encode("[Events]\n")),
    /no subtitles/,
  );
  assert.throws(
    () => subtitleFileToVtt("notes.txt", new TextEncoder().encode("hello")),
    /SRT, WebVTT, ASS or SSA/,
  );
});

test("subtitle files saved as UTF-16 decode correctly", () => {
  const text = "1\n00:00:01,000 --> 00:00:02,000\nÄpfel\n";
  const units = Uint16Array.from(text, (character) => character.charCodeAt(0));
  const bytes = new Uint8Array([0xff, 0xfe, ...new Uint8Array(units.buffer)]);
  assert.match(subtitleFileToVtt("german.srt", bytes), /Äpfel/);
});

test("media formats name HDR, codecs and immersive audio of the default tracks", () => {
  const tracks = [
    track({
      index: 0,
      kind: "video",
      codec: "hevc",
      dolby_vision: true,
      color_transfer: "smpte2084",
    }),
    track({ index: 1, kind: "audio", codec: "aac", channels: 2, language: "jpn" }),
    track({
      index: 2,
      kind: "audio",
      codec: "eac3",
      channels: 8,
      profile: "Dolby Digital Plus + Dolby Atmos",
      default: true,
      language: "eng",
    }),
    track({ index: 3, kind: "audio", codec: "ac3", commentary: true, language: "deu" }),
    track({ index: 4, kind: "subtitle", codec: "subrip", language: "eng" }),
    track({ index: 5, kind: "subtitle", codec: "subrip", language: "eng", forced: true }),
  ];
  assert.deepEqual(mediaFormats(tracks), ["Dolby Vision", "HEVC", "Dolby Atmos · 7.1"]);
  assert.deepEqual(trackLanguages(tracks, "audio"), ["Japanese", "English"]);
  assert.deepEqual(trackLanguages(tracks, "subtitle"), ["English"]);
  assert.deepEqual(
    mediaFormats([
      track({ index: 0, kind: "video", codec: "h264" }),
      track({ index: 1, kind: "audio", codec: "dts", profile: "DTS-HD MA", channels: 6 }),
    ]),
    ["H.264", "DTS-HD MA · 5.1"],
  );
});

test("title detail labels format runtimes, sizes, dates and crew", () => {
  assert.equal(runtimeLabel(128), "2h 8m");
  assert.equal(runtimeLabel(120), "2h");
  assert.equal(runtimeLabel(45), "45m");
  assert.equal(runtimeLabel(null), "");
  assert.equal(fileSizeLabel(5_950_614_829), "5.5 GB");
  assert.equal(fileSizeLabel(512), "512 B");
  assert.equal(releaseDateLabel("2025-12-18"), "December 18, 2025");
  assert.deepEqual(
    crewByRole([
      { name: "A", role: "Director" },
      { name: "B", role: "Writer" },
      { name: "C", role: "Director" },
      { name: "D", role: null },
    ]),
    [
      ["Director", ["A", "C"]],
      ["Writer", ["B"]],
    ],
  );
});
