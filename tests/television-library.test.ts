import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import { TelevisionLibrary, seriesCardMeta } from "../packages/features/src/television-library.ts";
import { expectedEpisode, orderEntry } from "../packages/features/src/television-input.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function detail(id: string, kind = "series") {
  return {
    series: {
      id,
      kind,
      libraryId: "library",
      title: id,
      protected: false,
      externalIds: {},
      episodeCount: 1,
      availableCount: 1,
      watchedCount: 0,
    },
    seasons: [],
    selectedOrder: { basis: kind === "anime" ? "absolute" : "aired", orderId: null },
  };
}

test("series open the first regular season while absolute and custom orders stay unfiltered", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        paths.push(path);
        if (path.includes("/orders?")) return { items: [], nextCursor: null };
        if (path.includes("/episodes?")) return { items: [], nextCursor: null };
        return {
          ...detail("series", path.endsWith("/anime") ? "anime" : "series"),
          seasons: [
            { id: "specials", number: 0, episodeCount: 1 },
            { id: "second", number: 2, episodeCount: 1 },
            { id: "first", number: 1, episodeCount: 1 },
          ],
        };
      },
    } as unknown as Api,
    false,
  );
  await model.select("series");
  assert.equal(model.getSnapshot().season, 1);
  assert(paths.at(-1)?.endsWith("order=aired&season=1"));
  await model.filter("aired", 0);
  assert(paths.at(-1)?.endsWith("order=aired&season=0"));
  await model.filter("aired", null);
  assert(paths.at(-1)?.endsWith("order=aired"));
  await model.select("anime");
  assert.equal(model.getSnapshot().season, null);
  assert(paths.at(-1)?.endsWith("order=absolute"));
});

test("series responses cannot survive a profile clear or a new selection", async () => {
  const first = deferred<ReturnType<typeof detail>>();
  const pendingThird = deferred<unknown>();
  const model = new TelevisionLibrary(
    {
      request: async (path: string) =>
        path.includes("/orders?")
          ? { items: [], nextCursor: null }
          : path.endsWith("/third")
            ? pendingThird.promise
            : path.includes("/episodes?")
              ? { items: [], nextCursor: null }
              : path.endsWith("/first")
                ? first.promise
                : detail("second", "anime"),
    } as unknown as Api,
    false,
  );
  const selecting = model.select("first");
  await model.select("second");
  first.resolve(detail("first"));
  await selecting;
  assert.equal(model.getSnapshot().selected?.series.id, "second");
  assert.equal(model.getSnapshot().order, "absolute");
  const third = model.select("third");
  model.clear();
  pendingThird.reject(new Error("protected old response"));
  await third;
  assert.deepEqual(model.getSnapshot().series, []);
  assert.equal(model.getSnapshot().selected, null);
});

test("episode filters reject obsolete pages and pagination rejects repeated cursors", async () => {
  const old = deferred<unknown>();
  let calls = 0;
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        if (path.includes("/orders?")) return { items: [], nextCursor: null };
        if (!path.includes("/episodes?")) return detail("series");
        calls++;
        if (path.includes("season=1")) return old.promise;
        return { items: [], nextCursor: calls > 1 ? "same" : null };
      },
    } as unknown as Api,
    false,
  );
  await model.select("series");
  const filtering = model.filter("aired", 1);
  await model.filter("absolute", null);
  old.resolve({ items: [{ id: "old" }], nextCursor: "old" });
  await filtering;
  assert.equal(model.getSnapshot().order, "absolute");
  assert.deepEqual(model.getSnapshot().episodes, []);
  await assert.rejects(model.moreEpisodes(), /Refresh episodes/);
});

test("viewing scope omits match reviews and discards an obsolete watched mutation", async () => {
  const paths: string[] = [];
  const mutation = deferred<unknown>();
  const model = new TelevisionLibrary(
    {
      request: async (path: string, method?: string) => {
        paths.push(path);
        if (path.includes("/orders?")) return { items: [], nextCursor: null };
        if (method === "PUT") return mutation.promise;
        if (path.includes("/episodes?")) return { items: [], nextCursor: null };
        if (path.includes("?query=")) return { items: [], nextCursor: null };
        return detail("series");
      },
    } as unknown as Api,
    false,
  );
  await model.refresh();
  await model.reviews();
  assert.ok(!paths.some((path) => path.includes("reviews")));
  await model.select("series");
  const marking = model.watched("episode", true);
  model.clear();
  mutation.reject(new Error("obsolete mutation error"));
  await marking;
  assert.equal(model.getSnapshot().loading, false);
  assert.equal(model.getSnapshot().selected, null);
});

test("marking a season follows the chosen order and keeps the loaded episodes", async () => {
  let watched = false;
  const writes: unknown[] = [];
  const lists: (string | undefined)[] = [];
  const model = new TelevisionLibrary(
    {
      request: async (path: string, method?: string, body?: { watched: boolean }) => {
        if (path.includes("/orders?")) return { items: [], nextCursor: null };
        if (method === "PUT") {
          watched = body!.watched;
          writes.push({ path, body });
          return body;
        }
        if (path.includes("/episodes?"))
          return {
            items: [{ id: "episode", occurrenceId: "episode", watched }],
            nextCursor: null,
          };
        const value = detail("series");
        return {
          ...value,
          series: { ...value.series, watchedCount: watched ? 1 : 0 },
          seasons: [{ id: "first", number: 1, episodeCount: 1, watched }],
        };
      },
    } as unknown as Api,
    false,
  );
  await model.select("series");
  model.subscribe(() => lists.push(model.getSnapshot().episodes[0]?.id));
  await model.seasonWatched(1, true);
  assert.deepEqual(writes, [
    {
      path: "/api/v1/series/series/season-state?order=aired",
      body: { season: 1, watched: true },
    },
  ]);
  assert(lists.every((episode) => episode === "episode"));
  const state = model.getSnapshot();
  assert.equal(state.episodes[0].watched, true);
  assert.equal(state.selected?.seasons[0].watched, true);
  assert.equal(state.selected?.series.watchedCount, 1);
  assert.equal(state.loading, false);
});

test("administrators load series without waiting for unmatched files", async () => {
  const pending = deferred<unknown>();
  const paths: string[] = [];
  const entry = { item: { id: "unmatched", title: "Unmatched" }, reason: "missing_series" };
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        paths.push(path);
        if (path.endsWith("/reviews")) return pending.promise;
        if (path.includes("/reviews?")) return { items: [], nextCursor: null };
        return { items: [detail("series").series], nextCursor: null };
      },
    } as unknown as Api,
    true,
  );
  await model.refresh();
  assert.equal(paths.length, 1);
  assert.equal(model.getSnapshot().series[0].id, "series");
  assert.equal(model.getSnapshot().loading, false);
  const loading = model.reviews();
  assert.equal(model.getSnapshot().series[0].id, "series");
  pending.resolve({ items: [entry], nextCursor: "next" });
  await loading;
  assert.deepEqual(model.getSnapshot().reviews, [entry]);
  await model.moreReviews();
  assert.equal(paths.at(-1), "/api/v1/series/reviews?cursor=next");
  assert.equal(model.getSnapshot().reviewCursor, null);
});

test("on-demand reviews discard responses and errors after a scope clear", async () => {
  for (const fail of [false, true]) {
    const pending = deferred<unknown>();
    const model = new TelevisionLibrary({ request: () => pending.promise } as unknown as Api, true);
    const loading = model.reviews();
    model.clear();
    if (fail) pending.reject(new Error("obsolete review error"));
    else pending.resolve({ items: [{ item: { id: "old" } }], nextCursor: "old" });
    await loading;
    assert.deepEqual(model.getSnapshot().reviews, []);
    assert.equal(model.getSnapshot().reviewCursor, null);
    assert.equal(model.getSnapshot().loading, false);
  }
});

test("matching a file refreshes the series and the open review list", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        paths.push(path);
        return { items: [], nextCursor: null };
      },
    } as unknown as Api,
    true,
  );
  await model.assign("item", {
    seriesId: "series",
    seriesTitle: null,
    season: 1,
    episodeNumbers: [1],
    absoluteEpisodeNumbers: [],
  });
  assert.equal(paths.length, 3);
  assert.equal(paths[0], "/api/v1/items/item/match-series");
  assert(paths[1].startsWith("/api/v1/series?"));
  assert.equal(paths[2], "/api/v1/series/reviews");
});

test("custom order pagination keeps repeated canonical episodes and binds its revision", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        paths.push(path);
        if (path.includes("/orders?"))
          return {
            items: [{ id: "story", seriesId: "series", name: "Story", revision: 7, entryCount: 2 }],
            nextCursor: null,
          };
        if (path.includes("/episodes?"))
          return {
            items: [{ id: "same", occurrenceId: path.includes("cursor=") ? "second" : "first" }],
            nextCursor: path.includes("cursor=") ? null : "page",
            orderRevision: 7,
          };
        return { ...detail("series"), selectedOrder: { basis: null, orderId: "story" } };
      },
    } as unknown as Api,
    false,
  );
  await model.select("series");
  await model.moreEpisodes();
  assert.deepEqual(
    model.getSnapshot().episodes.map((e) => e.occurrenceId),
    ["first", "second"],
  );
  assert.ok(
    paths.every(
      (path) => !path.includes("/episodes?") || path.includes("orderId=story&orderRevision=7"),
    ),
  );
});

test("catalog editor reads reject stale scope while inputs preserve explicit numbering", async () => {
  const delayed = deferred<unknown>();
  const model = new TelevisionLibrary(
    {
      request: async (path: string) =>
        path.includes("/orders?")
          ? { items: [], nextCursor: null }
          : path.includes("/episodes?")
            ? { items: [], nextCursor: null }
            : path.endsWith("/expected")
              ? delayed.promise
              : detail("series"),
    } as unknown as Api,
    true,
  );
  await model.select("series");
  const reading = model.expected();
  model.clear();
  delayed.reject(new Error("Old catalog error"));
  assert.equal(await reading, null);
  assert.deepEqual(expectedEpisode("1", "2", "14", "Title", "2028-02-29"), {
    season: 1,
    number: 2,
    absoluteNumber: 14,
    title: "Title",
    airDate: "2028-02-29",
  });
  assert.throws(() => expectedEpisode("1", "2", "", "", "2027-02-29"), /YYYY-MM-DD/);
  assert.throws(() => expectedEpisode("", "2", "", "", ""), /season and episode/);
  assert.equal(orderEntry("2", "1", "Group", false, ["first", "second"]).episodeIds.length, 2);
});

test("series cards shorten complete episode counts", () => {
  assert.equal(
    seriesCardMeta({ availableCount: 25, episodeCount: 25, genres: ["Animation", "Drama"] }),
    "25 episodes · Animation",
  );
  assert.equal(
    seriesCardMeta({ availableCount: 3, episodeCount: 12, genres: [] }),
    "3/12 episodes",
  );
});
