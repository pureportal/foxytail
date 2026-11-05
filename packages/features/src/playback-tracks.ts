import type { Chapter, FileTracks, SidecarSubtitle, Track } from "@foxytail/contracts";

export type TrackLabel = { name: string; detail: string };

export type TrackPreferences = {
  audioLanguage: string;
  subtitleLanguage: string;
  forcedSubtitles?: boolean;
};

export type TrackSelection = {
  audio_track?: number;
  subtitle_track?: number;
  subtitle_file_id?: string;
};

const codecNames: Record<string, string> = {
  aac: "AAC",
  ac3: "Dolby Digital",
  eac3: "Dolby Digital+",
  truehd: "Dolby TrueHD",
  dts: "DTS",
  flac: "FLAC",
  mp3: "MP3",
  opus: "Opus",
  vorbis: "Vorbis",
  pcm_s16le: "PCM",
  pcm_s24le: "PCM",
  h264: "H.264",
  hevc: "HEVC",
  av1: "AV1",
  vp9: "VP9",
  vp8: "VP8",
  mpeg2video: "MPEG-2",
  mpeg4: "MPEG-4",
  subrip: "SRT",
  webvtt: "WebVTT",
  mov_text: "Text",
  text: "Text",
  ass: "ASS",
  ssa: "SSA",
  hdmv_pgs_subtitle: "PGS",
  dvd_subtitle: "DVD",
  dvb_subtitle: "DVB",
  xsub: "XSUB",
};

const bitmapCodecs = new Set(["hdmv_pgs_subtitle", "dvd_subtitle", "dvb_subtitle", "xsub"]);

export function languageTag(code: string | null | undefined): string {
  const value = code?.trim() ?? "";
  if (!value || value.toLowerCase() === "und") return "";
  try {
    return new Intl.Locale(Intl.getCanonicalLocales(value)[0]!).language;
  } catch {
    return value.toLowerCase();
  }
}

export function languageName(code: string | null | undefined): string {
  const tag = languageTag(code);
  if (!tag) return "";
  try {
    const name = new Intl.DisplayNames(["en"], { type: "language" }).of(tag);
    return name && name !== tag ? name : (code ?? "");
  } catch {
    return code ?? "";
  }
}

function codecName(codec: string): string {
  return codecNames[codec] ?? codec.toUpperCase();
}

function channelLayout(channels: number | null | undefined): string {
  if (!channels) return "";
  if (channels === 1) return "Mono";
  if (channels === 2) return "Stereo";
  if (channels === 6) return "5.1";
  if (channels === 8) return "7.1";
  return `${channels} channels`;
}

function detailOf(parts: (string | null | undefined | false)[]): string {
  return parts.filter(Boolean).join(" · ");
}

function resolutionName(track: Track): string {
  const height = track.height ?? 0;
  const width = track.width ?? 0;
  if (!height) return "";
  if (width >= 3800 || height >= 2100) return "4K";
  if (width >= 2500 || height >= 1400) return "1440p";
  if (width >= 1900 || height >= 1000) return "1080p";
  if (width >= 1200 || height >= 700) return "720p";
  return `${height}p`;
}

function hdrName(track: Track): string {
  if (track.dolby_vision) return "Dolby Vision";
  if (track.color_transfer === "smpte2084") return "HDR10";
  if (track.color_transfer === "arib-std-b67") return "HLG";
  return "";
}

function audioFormatName(track: Track): string {
  const profile = track.profile ?? "";
  if (/atmos/i.test(profile)) return "Dolby Atmos";
  if (/DTS:X/i.test(profile)) return "DTS:X";
  return /^DTS-HD (MA|HRA)/i.exec(profile)?.[0] ?? codecName(track.codec);
}

function primary(tracks: Track[], kind: Track["kind"]): Track | undefined {
  const candidates = tracks.filter((track) => track.kind === kind);
  return candidates.find((track) => track.default) ?? candidates[0];
}

export function mediaFormats(tracks: Track[]): string[] {
  const video = primary(tracks, "video");
  const audio = primary(tracks, "audio");
  return [
    video && hdrName(video),
    video && codecName(video.codec),
    audio && detailOf([audioFormatName(audio), channelLayout(audio.channels)]),
  ].filter((value): value is string => Boolean(value));
}

export function trackLanguages(tracks: Track[], kind: Track["kind"]): string[] {
  return [
    ...new Set(
      tracks
        .filter((track) => track.kind === kind && !track.commentary)
        .map((track) => languageName(track.language))
        .filter(Boolean),
    ),
  ];
}

export function audioTrackLabel(track: Track, position: number): TrackLabel {
  const language = languageName(track.language);
  const name = language || track.title || `Track ${position + 1}`;
  return {
    name,
    detail: detailOf([
      language && track.title,
      track.commentary && "Commentary",
      track.visual_impaired && "Audio description",
      channelLayout(track.channels),
      codecName(track.codec),
    ]),
  };
}

export function subtitleTrackLabel(track: Track, position: number): TrackLabel {
  const language = languageName(track.language);
  const name = language || track.title || `Track ${position + 1}`;
  return {
    name,
    detail: detailOf([
      language && track.title,
      track.forced && "Forced",
      track.hearing_impaired && "SDH",
      codecName(track.codec),
    ]),
  };
}

export function sidecarLabel(track: SidecarSubtitle): TrackLabel {
  const language = languageName(track.language);
  return {
    name: language || track.title,
    detail: detailOf([
      language && track.title,
      track.forced && "Forced",
      track.hearing_impaired && "SDH",
    ]),
  };
}

export function videoTrackLabel(track: Track, position: number): TrackLabel {
  const resolution = resolutionName(track);
  return {
    name: track.title || resolution || `Track ${position + 1}`,
    detail: detailOf([
      track.title && resolution,
      codecName(track.codec),
      hdrName(track),
      track.frame_rate ? `${Number(track.frame_rate.toFixed(3))} fps` : "",
    ]),
  };
}

export function versionLabel(file: FileTracks): string {
  const video = file.tracks.find((track) => track.kind === "video");
  return (
    detailOf([
      video && resolutionName(video),
      video && codecName(video.codec),
      video && hdrName(video),
      file.bitrate > 0 && `${(file.bitrate / 1_000_000).toFixed(1)} Mbps`,
    ]) || "Version"
  );
}

export function preferredTracks(file: FileTracks, preferences: TrackPreferences): TrackSelection {
  const selection: TrackSelection = {};
  const audioLanguage = languageTag(preferences.audioLanguage);
  if (audioLanguage) {
    const candidates = file.tracks.filter(
      (track) =>
        track.kind === "audio" &&
        languageTag(track.language) === audioLanguage &&
        !track.commentary &&
        !track.visual_impaired,
    );
    const audio = candidates.find((track) => track.default) ?? candidates[0];
    if (audio) selection.audio_track = audio.index;
  }
  const subtitleLanguage = languageTag(preferences.subtitleLanguage);
  const audioTracks = file.tracks.filter((track) => track.kind === "audio");
  const spoken =
    audioTracks.find((track) => track.index === selection.audio_track) ??
    audioTracks.find((track) => track.default) ??
    audioTracks[0];
  const language = subtitleLanguage || languageTag(spoken?.language);
  const forcedOnly = !subtitleLanguage;
  if (!language || (forcedOnly && preferences.forcedSubtitles === false)) return selection;
  const embedded = file.tracks.filter(
    (track) =>
      track.kind === "subtitle" &&
      track.selectable &&
      !bitmapCodecs.has(track.codec) &&
      languageTag(track.language) === language &&
      (!forcedOnly || track.forced),
  );
  const external = file.sidecars.filter(
    (track) =>
      track.selectable && languageTag(track.language) === language && (!forcedOnly || track.forced),
  );
  const rank = (track: { forced: boolean; hearing_impaired: boolean }) =>
    Number(track.forced) * 2 + Number(track.hearing_impaired);
  const bestEmbedded = embedded.toSorted((a, b) => rank(a) - rank(b))[0];
  const bestExternal = external.toSorted((a, b) => rank(a) - rank(b))[0];
  if (bestEmbedded && (!bestExternal || rank(bestEmbedded) <= rank(bestExternal)))
    selection.subtitle_track = bestEmbedded.index;
  else if (bestExternal) selection.subtitle_file_id = bestExternal.id;
  return selection;
}

export type QualityOption = {
  height: number;
  label: string;
  max_width: number;
  max_height: number;
  max_bitrate: number;
};

const qualitySteps = [
  { height: 2160, width: 3840, bitrate: 20_000_000 },
  { height: 1440, width: 2560, bitrate: 12_000_000 },
  { height: 1080, width: 1920, bitrate: 8_000_000 },
  { height: 720, width: 1280, bitrate: 4_000_000 },
  { height: 480, width: 854, bitrate: 2_000_000 },
  { height: 360, width: 640, bitrate: 1_000_000 },
];

export function qualityOptions(video: Track | undefined): QualityOption[] {
  const height = video?.height ?? 0;
  return qualitySteps
    .filter((step) => step.height < height)
    .map((step) => ({
      height: step.height,
      label: `${step.height}p`,
      max_width: step.width,
      max_height: step.height,
      max_bitrate: step.bitrate,
    }));
}

const introTitle =
  /^\s*(intro(duction)?|opening( credits| theme)?|op\d*|recap|previously\b.*|cold open)\s*$/i;
const creditsTitle =
  /^\s*(outro|ending( credits| theme)?|ed\d*|end credits|credits|preview|next episode)\s*$/i;

export function currentChapter(chapters: Chapter[], position: number): Chapter | undefined {
  return chapters.find((chapter) => position >= chapter.start && position < chapter.end);
}

export function skippableChapter(chapter: Chapter | undefined): boolean {
  return Boolean(chapter?.title && introTitle.test(chapter.title));
}

export function creditsChapter(chapter: Chapter | undefined): boolean {
  return Boolean(chapter?.title && creditsTitle.test(chapter.title));
}

export function qualityLimit(video: Track | undefined, height: number): QualityOption | null {
  return qualityOptions(video).find((option) => option.height === height) ?? null;
}

const recapTitle = /^\s*(recap|previously\b.*)\s*$/i;

export function skipLabel(chapter: Chapter | undefined, duration: number): string | null {
  if (!chapter?.title) return null;
  if (recapTitle.test(chapter.title)) return "Skip recap";
  if (introTitle.test(chapter.title)) return "Skip intro";
  if (creditsTitle.test(chapter.title) && chapter.end < duration - 5) return "Skip credits";
  return null;
}

export function parseTimestamp(value: string): number | null {
  const text = value.trim();
  if (/^\d+$/.test(text)) return Number(text) * 60;
  const match = /^(?:(\d+):)?(\d+):(\d+)$/.exec(text);
  if (!match) return null;
  const hours = Number(match[1] ?? 0);
  const minutes = Number(match[2]);
  const seconds = Number(match[3]);
  if (seconds >= 60 || (match[1] !== undefined && minutes >= 60)) return null;
  return hours * 3600 + minutes * 60 + seconds;
}

export function episodeLabel(episode: {
  season?: number | null;
  number?: number | null;
  absolute_number?: number | null;
  title?: string | null;
}): string {
  const code =
    episode.season != null && episode.number != null
      ? `S${String(episode.season).padStart(2, "0")}E${String(episode.number).padStart(2, "0")}`
      : episode.number != null || episode.absolute_number != null
        ? `Episode ${episode.number ?? episode.absolute_number}`
        : "";
  return detailOf([code, episode.title]);
}

const commonLanguages = [
  "ar",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "es",
  "fi",
  "fr",
  "he",
  "hi",
  "hu",
  "id",
  "it",
  "ja",
  "ko",
  "nl",
  "no",
  "pl",
  "pt",
  "ro",
  "ru",
  "sv",
  "th",
  "tr",
  "uk",
  "vi",
  "zh",
];

export function languageOptions(selected: string): { tag: string; name: string }[] {
  const current = languageTag(selected);
  const tags = current && !commonLanguages.includes(current) ? [current] : [];
  return [...commonLanguages, ...tags]
    .map((tag) => ({ tag, name: languageName(tag) || tag }))
    .toSorted((a, b) => a.name.localeCompare(b.name, "en"));
}
