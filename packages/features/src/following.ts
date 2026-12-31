import type {
  DiscoverItem,
  FollowedSeries,
  TelevisionSeries,
  UpcomingEpisode,
} from "@foxytail/contracts";
import {
  allPages,
  follow_series,
  list_followed_series,
  list_upcoming_episodes,
  unfollow_series,
  type Api,
} from "@foxytail/sdk";
import type { DiscoverKind } from "./discover.ts";

export type ComingUp = {
  upcoming: UpcomingEpisode[];
  followed: FollowedSeries[];
};
export type UpcomingDay = {
  date: string;
  label: string;
  episodes: UpcomingEpisode[];
};

export function seriesTmdbId(series: Pick<TelevisionSeries, "externalIds">): string | null {
  const reference = (series.externalIds as Record<string, { id?: unknown } | undefined>)["tmdb:tv"];
  return typeof reference?.id === "string" ? reference.id : null;
}

export function canFollowSeries(series: TelevisionSeries, child: boolean) {
  return !child && !series.protected && seriesTmdbId(series) !== null;
}

export function canFollowDiscovered(kind: DiscoverKind, item: DiscoverItem, child: boolean) {
  return !child && item.entity === "tv" && (kind === "series" || kind === "anime");
}

export async function followedSeriesIds(api: Api): Promise<ReadonlySet<string>> {
  const followed = await allPages((query) => list_followed_series(api, query));
  return new Set(followed.map((series) => series.tmdbId));
}

export async function isSeriesFollowed(api: Api, tmdbId: string) {
  return (await followedSeriesIds(api)).has(tmdbId);
}

export async function setSeriesFollowed(api: Api, tmdbId: string, followed: boolean) {
  await (followed ? follow_series(api, { tmdbId }) : unfollow_series(api, { tmdbId }));
}

export async function loadComingUp(api: Api): Promise<ComingUp> {
  const [upcoming, followed] = await Promise.all([
    allPages((query) => list_upcoming_episodes(api, query)),
    allPages((query) => list_followed_series(api, query)),
  ]);
  return { upcoming, followed };
}

function calendarDay(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayLabel(date: string, now: Date) {
  const tomorrow = new Date(now);
  tomorrow.setDate(now.getDate() + 1);
  if (date === calendarDay(now)) return "Today";
  if (date === calendarDay(tomorrow)) return "Tomorrow";
  return new Intl.DateTimeFormat("en", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: date.startsWith(String(now.getFullYear())) ? undefined : "numeric",
    timeZone: "UTC",
  }).format(new Date(`${date}T00:00:00Z`));
}

export function upcomingDays(episodes: readonly UpcomingEpisode[], now = new Date()) {
  const days = new Map<string, UpcomingEpisode[]>();
  for (const episode of episodes)
    days.set(episode.airDate, [...(days.get(episode.airDate) ?? []), episode]);
  return [...days].map(([date, listed]): UpcomingDay => ({
    date,
    label: dayLabel(date, now),
    episodes: listed,
  }));
}

export function upcomingEpisodeLabel({ season, number, episodeTitle }: UpcomingEpisode) {
  return [`Season ${season}, episode ${number}`, episodeTitle].filter(Boolean).join(" · ");
}
