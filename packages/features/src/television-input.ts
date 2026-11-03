import type {
  TelevisionExpectedEpisode,
  TelevisionOrderEntry,
  TelevisionEpisodeChoice,
} from "@foxytail/contracts";

function number(value: string, zero: boolean) {
  if (!value.trim()) return null;
  if (!/^\d+$/.test(value.trim())) throw new Error("Enter a whole episode or season number.");
  const parsed = Number(value);
  if (parsed < (zero ? 0 : 1) || parsed > 10000)
    throw new Error("Use a season from 0 to 10,000 and episodes from 1 to 10,000.");
  return parsed;
}
export function expectedEpisode(
  season: string,
  episode: string,
  absolute: string,
  title: string,
  date: string,
): TelevisionExpectedEpisode {
  const sourceSeason = number(season, true),
    sourceEpisode = number(episode, false),
    absoluteNumber = number(absolute, false);
  if (
    (sourceSeason == null) !== (sourceEpisode == null) ||
    (sourceEpisode == null && absoluteNumber == null)
  )
    throw new Error("Enter a season and episode, or an absolute episode number.");
  if (
    date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      date.startsWith("0000") ||
      !Number.isFinite(Date.parse(`${date}T00:00:00Z`)) ||
      new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== date)
  )
    throw new Error("Enter a date as YYYY-MM-DD.");
  return {
    season: sourceSeason,
    number: sourceEpisode,
    absolute_number: absoluteNumber,
    title: title.trim() || null,
    air_date: date || null,
  };
}
export function orderEntry(
  season: string,
  episode: string,
  title: string,
  special: boolean,
  episodes: string[],
): TelevisionOrderEntry {
  const entryNumber = number(episode, false);
  if (entryNumber == null || !episodes.length)
    throw new Error("Enter an episode number and select its library episodes.");
  return {
    id: null,
    season: number(season, true),
    number: entryNumber,
    title: title.trim() || null,
    special,
    episode_ids: episodes,
  };
}
export function episodeChoiceLabel(episode: TelevisionEpisodeChoice) {
  const coordinates =
    episode.number != null
      ? `S${episode.season} E${episode.number}`
      : `Episode ${episode.absolute_number}`;
  return episode.title ? `${coordinates} · ${episode.title}` : coordinates;
}
