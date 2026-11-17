import type { YoutubeVideo } from "@foxytail/contracts";

export type YoutubeChannelTab = "videos" | "shorts" | "live" | "playlists";

export type YoutubeView =
  | { kind: "home" }
  | { kind: "subscriptions" }
  | { kind: "library" }
  | { kind: "history" }
  | { kind: "watch"; video: string; list: string | null; start: number | null }
  | { kind: "channel"; channel: string; tab: YoutubeChannelTab }
  | { kind: "playlist"; list: string }
  | { kind: "results"; query: string };

export const youtubeChannelTabs: Record<YoutubeChannelTab, string> = {
  videos: "Videos",
  shorts: "Shorts",
  live: "Live",
  playlists: "Playlists",
};

const videoPattern = /^[A-Za-z0-9_-]{11}$/;
const channelPattern = /^UC[A-Za-z0-9_-]{22}$/;
const handlePattern = /^@[\p{L}\p{N}._-]{3,100}$/u;
const listPattern = /^[A-Za-z0-9_-]{2,64}$/;

function matches(pattern: RegExp, value: string | null): value is string {
  return value !== null && pattern.test(value);
}

export function youtubeStart(value: string | null) {
  if (!value) return null;
  if (/^\d+s?$/.test(value)) return Number.parseInt(value, 10);
  const parts = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(value);
  if (!parts || !parts[0]) return null;
  const [, hours = "0", minutes = "0", seconds = "0"] = parts;
  return Number(hours) * 3600 + Number(minutes) * 60 + Number(seconds);
}

export function readYoutubeView(detail: string | null, search: string): YoutubeView {
  const params = new URLSearchParams(search);
  const list = params.get("list");
  switch (detail) {
    case "subscriptions":
    case "library":
    case "history":
      return { kind: detail };
    case "watch": {
      const video = params.get("v");
      if (!matches(videoPattern, video)) return { kind: "home" };
      return {
        kind: "watch",
        video,
        list: matches(listPattern, list) ? list : null,
        start: youtubeStart(params.get("t")),
      };
    }
    case "channel": {
      const channel = params.get("id");
      if (!matches(channelPattern, channel) && !matches(handlePattern, channel))
        return { kind: "home" };
      const tab = params.get("tab");
      return {
        kind: "channel",
        channel,
        tab:
          tab !== null && Object.hasOwn(youtubeChannelTabs, tab)
            ? (tab as YoutubeChannelTab)
            : "videos",
      };
    }
    case "playlist":
      return list === "liked" || matches(listPattern, list)
        ? { kind: "playlist", list }
        : { kind: "home" };
    case "results": {
      const query = params.get("q")?.trim() ?? "";
      return query ? { kind: "results", query: query.slice(0, 200) } : { kind: "home" };
    }
    default:
      return { kind: "home" };
  }
}

function query(values: Record<string, string | number | null>) {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(values))
    if (value !== null && value !== "") params.set(name, String(value));
  const text = params.toString();
  return text ? `?${text}` : "";
}

export function youtubeRoute(view: YoutubeView): { detail: string | null; search: string } {
  switch (view.kind) {
    case "home":
      return { detail: null, search: "" };
    case "subscriptions":
    case "library":
    case "history":
      return { detail: view.kind, search: "" };
    case "watch":
      return {
        detail: "watch",
        search: query({ v: view.video, list: view.list, t: view.start || null }),
      };
    case "channel":
      return {
        detail: "channel",
        search: query({ id: view.channel, tab: view.tab === "videos" ? null : view.tab }),
      };
    case "playlist":
      return { detail: "playlist", search: query({ list: view.list }) };
    case "results":
      return { detail: "results", search: query({ q: view.query }) };
  }
}

const youtubeHosts = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

function watch(video: string | null | undefined, url: URL): YoutubeView | null {
  if (!video || !videoPattern.test(video)) return null;
  const list = url.searchParams.get("list");
  return {
    kind: "watch",
    video,
    list: matches(listPattern, list) ? list : null,
    start: youtubeStart(url.searchParams.get("t") ?? url.searchParams.get("start")),
  };
}

export function parseYoutubeLink(text: string): YoutubeView | null {
  const value = text.trim();
  if (handlePattern.test(value)) return { kind: "channel", channel: value, tab: "videos" };
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const [first = "", second] = url.pathname.split("/").filter(Boolean);
  if (host === "youtu.be") return watch(first, url);
  if (!youtubeHosts.has(host)) return null;
  if (first === "watch") return watch(url.searchParams.get("v"), url);
  if (first === "shorts" || first === "live" || first === "embed" || first === "v")
    return watch(second, url);
  if (first === "playlist") {
    const list = url.searchParams.get("list");
    return matches(listPattern, list) ? { kind: "playlist", list } : null;
  }
  if (first === "channel" && second && channelPattern.test(second))
    return { kind: "channel", channel: second, tab: "videos" };
  const handle = decodeURIComponent(first);
  if (handlePattern.test(handle)) {
    const tab =
      second && Object.hasOwn(youtubeChannelTabs, second)
        ? (second as YoutubeChannelTab)
        : "videos";
    return { kind: "channel", channel: handle, tab: second === "streams" ? "live" : tab };
  }
  return null;
}

export function youtubeCount(value: number) {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(
    value,
  );
}

function plural(value: number, noun: string) {
  return `${youtubeCount(value)} ${value === 1 ? noun : `${noun}s`}`;
}

export function youtubeViews(value: number) {
  return plural(value, "view");
}

export function youtubeSubscribers(value: number) {
  return plural(value, "subscriber");
}

export function youtubeVideoCount(value: number) {
  return plural(value, "video");
}

export function youtubeDuration(totalSeconds: number) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, "0");
  return hours ? `${hours}:${String(minutes).padStart(2, "0")}:${rest}` : `${minutes}:${rest}`;
}

const ageUnits = [
  ["year", 365 * 24 * 3600],
  ["month", 30 * 24 * 3600],
  ["week", 7 * 24 * 3600],
  ["day", 24 * 3600],
  ["hour", 3600],
  ["minute", 60],
] as const;

const adjacentAges: Partial<Record<(typeof ageUnits)[number][0], readonly [string, string]>> = {
  year: ["last year", "next year"],
  month: ["last month", "next month"],
  week: ["last week", "next week"],
  day: ["yesterday", "tomorrow"],
};

export function youtubeAge(date: string, now = Date.now()) {
  const seconds = Math.round((Date.parse(date) - now) / 1000);
  const [unit, size] = ageUnits.find(([, size]) => Math.abs(seconds) >= size) ?? ["minute", 60];
  const value = Math.trunc(seconds / size);
  if (value === 0) return `this ${unit}`;
  const adjacent = adjacentAges[unit];
  if (adjacent && Math.abs(value) === 1) return adjacent[value < 0 ? 0 : 1];
  const amount = `${Math.abs(value)} ${unit}${Math.abs(value) === 1 ? "" : "s"}`;
  return value < 0 ? `${amount} ago` : `in ${amount}`;
}

export function youtubeMeta(video: YoutubeVideo, now = Date.now()) {
  if (video.live === "live") return "Live now";
  if (video.live === "upcoming")
    return video.scheduled_at
      ? `Premieres ${new Intl.DateTimeFormat("en", { dateStyle: "medium", timeStyle: "short" }).format(new Date(video.scheduled_at))}`
      : "Upcoming";
  return [
    video.view_count === null || video.view_count === undefined
      ? null
      : youtubeViews(video.view_count),
    video.published_at ? youtubeAge(video.published_at, now) : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export function youtubeProgress(video: YoutubeVideo) {
  if (video.watched) return 100;
  const position = video.progress_seconds ?? 0;
  const duration = video.duration_seconds ?? 0;
  return position > 0 && duration > 0 ? Math.min(100, (position / duration) * 100) : null;
}

export function youtubeResume(video: YoutubeVideo) {
  return !video.watched && video.progress_seconds && video.progress_seconds >= 15
    ? Math.floor(video.progress_seconds)
    : null;
}

export function youtubeShareUrl(video: string, seconds: number | null) {
  const link = new URL(`https://youtu.be/${encodeURIComponent(video)}`);
  const start = Math.floor(seconds ?? 0);
  if (start >= 5) link.searchParams.set("t", String(start));
  return link.toString();
}

export function youtubeRegion(language: string) {
  const region = /^[a-z]{2,3}[-_]([A-Za-z]{2})\b/.exec(language)?.[1];
  return region?.toUpperCase();
}

export type DescriptionPart =
  | { kind: "text"; text: string }
  | { kind: "link"; text: string; href: string }
  | { kind: "time"; text: string; seconds: number };

const descriptionToken =
  /(https?:\/\/[^\s<>"]+[^\s<>".,;:!?)\]'])|(?<![\d:])((?:\d{1,2}:)?\d{1,2}:\d{2})(?![\d:])/g;

export function descriptionParts(text: string): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  let last = 0;
  for (const match of text.matchAll(descriptionToken)) {
    const index = match.index;
    if (index > last) parts.push({ kind: "text", text: text.slice(last, index) });
    const [token, link, time] = match;
    if (link) parts.push({ kind: "link", text: link, href: link });
    else if (time)
      parts.push({
        kind: "time",
        text: time,
        seconds: time.split(":").reduce((total, part) => total * 60 + Number(part), 0),
      });
    last = index + token.length;
  }
  if (last < text.length) parts.push({ kind: "text", text: text.slice(last) });
  return parts;
}

export function youtubeRemaining(video: YoutubeVideo) {
  const position = youtubeResume(video);
  if (position === null || !video.duration_seconds) return null;
  const minutes = Math.ceil(Math.max(0, video.duration_seconds - position) / 60);
  return minutes <= 1 ? "Less than a minute left" : `${minutes} min left`;
}

export type YoutubeFeedGroup = { label: string; videos: YoutubeVideo[] };

export const youtubeFeedPreview = 24;

export function youtubeFeedGroups(videos: readonly YoutubeVideo[], now = Date.now()) {
  const midnight = new Date(now);
  midnight.setHours(0, 0, 0, 0);
  const today = midnight.getTime();
  const boundaries: ReadonlyArray<readonly [string, number]> = [
    ["Today", today],
    ["Yesterday", today - 86_400_000],
    ["This week", today - 6 * 86_400_000],
    ["This month", today - 29 * 86_400_000],
  ];
  const groups: YoutubeFeedGroup[] = [];
  for (const video of videos) {
    const published = video.published_at ? Date.parse(video.published_at) : Number.NaN;
    const label = Number.isNaN(published)
      ? "Earlier"
      : (boundaries.find(([, start]) => published >= start)?.[0] ?? "Earlier");
    const group = groups.at(-1);
    if (group?.label === label) group.videos.push(video);
    else groups.push({ label, videos: [video] });
  }
  return groups;
}
