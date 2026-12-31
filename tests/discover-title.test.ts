import assert from "node:assert/strict";
import test from "node:test";
import type { DiscoverDetails, DiscoverItem, Library } from "../packages/contracts/src/index.ts";
import { discoverActions } from "../packages/features/src/discover-actions.ts";
import {
  DiscoverTitle,
  discoverRequestOptions,
  seasonChoices,
} from "../packages/features/src/discover-title.ts";
import { loadPerson, personLife } from "../packages/features/src/people.ts";
import type { Api } from "../packages/sdk/src/index.ts";

const integration = "3f8a1c2e-7b4d-4e5f-9a6b-1c2d3e4f5a6b";

const movie = {
  id: "603",
  entity: "movie",
  kind: "movie",
  title: "Quiet Harbor",
  creators: [],
  genres: [],
  votes: 0,
} as DiscoverItem;

const series = {
  ...movie,
  id: "1399",
  entity: "tv",
  kind: "series",
  title: "Long Winter",
};

function details(changes: Partial<DiscoverDetails> = {}) {
  return {
    integrationId: integration,
    item: null,
    title: {},
    seasons: [],
    languages: [],
    similar: [],
    ...changes,
  } as unknown as DiscoverDetails;
}

const library = {
  id: "library",
  name: "Media",
  kinds: ["movie", "series"],
  folders: [{ id: "folder", kind: "movie" }],
  available: true,
  protected: false,
} as unknown as Library;

function server(found: DiscoverDetails) {
  const sent: { path: string; body: unknown }[] = [];
  const api = {
    request: async (path: string, options?: { body?: unknown }) => {
      const { pathname } = new URL(path, "http://server");
      if (pathname.endsWith("/title-details")) return found;
      if (pathname.endsWith("/libraries")) return { items: [library], nextCursor: null };
      if (pathname.endsWith("/playback-languages"))
        return Object.fromEntries(
          ["movies", "series", "anime"].map((category) => [
            category,
            { audioLanguages: ["de"], subtitleLanguages: [] },
          ]),
        );
      sent.push({ path: pathname, body: options?.body });
      return { items: [], nextCursor: null };
    },
  } as unknown as Api;
  return { api, sent };
}

const viewer = { admin: false, locales: ["en-US"] };
const none = new Set<string>();

test("a discovered title keeps what the card already knew until its details arrive", async () => {
  const cast = details({
    seasons: [{ number: 1, name: "Season 1", episodes: 8 }] as never,
  });
  const { api } = server(cast);
  const title = new DiscoverTitle(api, { kind: "series", id: series.id }, viewer, {
    kind: "series",
    item: series,
    integration,
  });
  assert.equal(title.getSnapshot().item?.title, "Long Winter");
  assert.equal(discoverRequestOptions(title.getSnapshot(), "series", viewer).ready, false);
  await title.load();
  const options = discoverRequestOptions(title.getSnapshot(), "series", viewer);
  assert.equal(options.ready, true);
  assert.equal(options.label, "Request");
  assert.deepEqual(
    options.seasons.map((season) => season.number),
    [1],
  );
  assert.equal(title.getSnapshot().audio, "de");
});

test("specials follow the seasons and empty seasons are left out", async () => {
  const { api } = server(
    details({
      item: series,
      seasons: [
        { number: 0, name: "Specials", episodes: 2 },
        { number: 1, name: "Season 1", episodes: 8 },
        { number: 2, name: "Season 2", episodes: 6 },
        { number: 3, name: "Season 3", episodes: 0 },
      ],
    }),
  );
  const title = new DiscoverTitle(api, { kind: "series", id: series.id }, viewer);
  await title.load();
  assert.deepEqual(
    discoverRequestOptions(title.getSnapshot(), "series", viewer).seasons.map(
      (season) => season.name,
    ),
    ["Season 1", "Season 2", "Specials"],
  );
});

test("season tiles start with a total that leaves out the specials", () => {
  const seasons = [
    { number: 1, name: "Season 1", episodes: 8, airDate: "2023-10-02" },
    { number: 2, name: "Season 2", episodes: 1, airDate: null },
    { number: 0, name: "Specials", episodes: 3 },
  ];
  const tiles = (chosen: number[]) =>
    seasonChoices(seasons, chosen).map(({ name, year, episodes, chosen: ticked }) =>
      [ticked ? "x" : "-", name, year, episodes].join("|"),
    );
  assert.deepEqual(tiles([]), [
    "x|All seasons||9 episodes",
    "-|Season 1|2023|8 episodes",
    "-|Season 2||1 episode",
    "-|Specials||3 episodes",
  ]);
  assert.deepEqual(tiles([0, 1]), [
    "-|All seasons||9 episodes",
    "x|Season 1|2023|8 episodes",
    "-|Season 2||1 episode",
    "x|Specials||3 episodes",
  ]);
});

test("choosing seasons drops the single episode and keeps seasons in order", () => {
  const { api } = server(details());
  const title = new DiscoverTitle(api, { kind: "series", id: series.id }, viewer);
  title.toggleSeason(3);
  title.chooseEpisode("e4");
  assert.equal(title.getSnapshot().episode, "4");
  title.toggleSeason(1);
  assert.deepEqual(title.getSnapshot().seasons, [1, 3]);
  assert.equal(title.getSnapshot().episode, "");
  title.toggleSeason(3);
  assert.deepEqual(title.getSnapshot().seasons, [1]);
});

test("a title that no longer exists fails to load instead of showing an empty page", async () => {
  const { api } = server(details());
  const title = new DiscoverTitle(api, { kind: "movie", id: "0" }, viewer);
  await assert.rejects(title.load());
});

test("card menus offer only what fits the title", () => {
  const keys = (item: DiscoverItem, kind: "movie" | "series" | "books" = "movie") =>
    discoverActions(kind, item, { child: false, followed: none }).map(({ key }) => key);
  assert.deepEqual(keys(movie), ["details", "request"]);
  assert.deepEqual(keys({ ...movie, inLibrary: true, libraryId: "owned" }), [
    "play",
    "library",
    "details",
  ]);
  assert.deepEqual(keys({ ...movie, request: { id: "r", status: "monitoring" } as never }), [
    "details",
    "requests",
  ]);
  assert.deepEqual(keys(series, "series"), ["details", "request", "follow"]);
  assert.deepEqual(keys({ ...movie, entity: "work", kind: "book" }, "books"), ["details"]);
  const followed = discoverActions("series", series, {
    child: false,
    followed: new Set([series.id]),
  });
  assert.equal(followed.at(-1)?.label, "Unfollow");
});

test("a person's life reads as dates and birthplace", () => {
  assert.match(personLife({ birthday: "1964-09-02", birthplace: "Beirut" }), /1964.* · Beirut$/);
  assert.match(personLife({ birthday: "1930-01-01", deathday: "2020-10-31" }), /1930.* – .*2020/);
  assert.equal(personLife({}), "");
});

test("a person's library titles stay when their biography fails to load", async () => {
  const api = {
    request: async (path: string) => {
      if (path.startsWith("/api/v1/person-details")) throw new Error("offline");
      return { name: "Robin Vance", profile: null, titles: [{ type: "movie", id: "1" }] };
    },
  } as unknown as Api;
  const person = await loadPerson(api, "Robin Vance", { child: false });
  assert.equal(person.owned.length, 1);
  assert.equal(person.biography, "");
  assert.match(String(person.failure), /offline/);
});
