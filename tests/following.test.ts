import assert from "node:assert/strict";
import test from "node:test";
import type {
  DiscoverItem,
  TelevisionSeries,
  UpcomingEpisode,
} from "../packages/contracts/src/index.ts";
import { Api } from "../packages/sdk/src/index.ts";
import {
  canFollowDiscovered,
  canFollowSeries,
  isSeriesFollowed,
  upcomingDays,
  upcomingEpisodeLabel,
} from "../packages/features/src/following.ts";

const episode = (id: string, airDate: string, episodeTitle: string | null = null) =>
  ({ id, airDate, season: 2, number: 3, episodeTitle }) as UpcomingEpisode;

test("upcoming episodes are grouped by day with today and tomorrow named", () => {
  const now = new Date(2026, 11, 31, 22);
  const days = upcomingDays(
    [
      episode("a", "2026-12-31"),
      episode("b", "2027-01-01"),
      episode("c", "2027-01-01"),
      episode("d", "2027-01-08"),
    ],
    now,
  );
  assert.deepEqual(
    days.map((day) => [day.label, day.episodes.map((entry) => entry.id)]),
    [
      ["Today", ["a"]],
      ["Tomorrow", ["b", "c"]],
      ["Friday, January 8, 2027", ["d"]],
    ],
  );
  assert.equal(upcomingDays([episode("e", "2026-12-28")], now)[0]?.label, "Monday, December 28");
});

test("an upcoming episode without a title only shows its number", () => {
  assert.equal(upcomingEpisodeLabel(episode("a", "2026-12-31")), "Season 2, episode 3");
  assert.equal(
    upcomingEpisodeLabel(episode("a", "2026-12-31", "Reunion")),
    "Season 2, episode 3 · Reunion",
  );
});

test("only series with a TMDB entry can be followed, and not by children", () => {
  const series = {
    protected: false,
    externalIds: { "tmdb:tv": { id: "1399" } },
  } as unknown as TelevisionSeries;
  assert.equal(canFollowSeries(series, false), true);
  assert.equal(canFollowSeries(series, true), false);
  assert.equal(canFollowSeries({ ...series, protected: true }, false), false);
  assert.equal(canFollowSeries({ ...series, externalIds: {} }, false), false);
  const found = { entity: "tv" } as DiscoverItem;
  assert.equal(canFollowDiscovered("anime", found, false), true);
  assert.equal(canFollowDiscovered("hentai", found, false), false);
  assert.equal(canFollowDiscovered("series", found, true), false);
  assert.equal(canFollowDiscovered("series", { ...found, entity: "movie" }, false), false);
});

test("a series counts as followed on any page of the list", async () => {
  const api = new Api("https://media.example", "token", async (input) => {
    const cursor = new URL(String(input)).searchParams.get("cursor");
    const body = cursor
      ? { items: [{ tmdbId: "2" }], nextCursor: null }
      : { items: [{ tmdbId: "1" }], nextCursor: "next" };
    return { ok: true, status: 200, json: async () => body } as Response;
  });
  assert.equal(await isSeriesFollowed(api, "2"), true);
  assert.equal(await isSeriesFollowed(api, "3"), false);
});
