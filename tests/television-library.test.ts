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
      library_id: "library",
      title: id,
      protected: false,
      external_ids: {},
      episode_count: 1,
      available_count: 1,
      watched_count: 0,
    },
    seasons: [],
    selected_order: { basis: kind === "anime" ? "absolute" : "aired", order_id: null },
  };
}

test("series open the first regular season while absolute and custom orders stay unfiltered", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        paths.push(path);
        if (path.endsWith("/orders")) return [];
        if (path.includes("/episodes?")) return { items: [], next_cursor: null };
        return {
          ...detail("series", path.endsWith("/anime") ? "anime" : "series"),
          seasons: [
            { id: "specials", number: 0, episode_count: 1 },
            { id: "second", number: 2, episode_count: 1 },
            { id: "first", number: 1, episode_count: 1 },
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
        path.endsWith("/orders")
          ? []
          : path.endsWith("/third")
            ? pendingThird.promise
            : path.includes("/episodes?")
              ? { items: [], next_cursor: null }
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
        if (path.endsWith("/orders")) return [];
        if (!path.includes("/episodes?")) return detail("series");
        calls++;
        if (path.includes("season=1")) return old.promise;
        return { items: [], next_cursor: calls > 1 ? "same" : null };
      },
    } as unknown as Api,
    false,
  );
  await model.select("series");
  const filtering = model.filter("aired", 1);
  await model.filter("absolute", null);
  old.resolve({ items: [{ id: "old" }], next_cursor: "old" });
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
        if (path.endsWith("/orders")) return [];
        if (method === "PUT") return mutation.promise;
        if (path.includes("/episodes?")) return { items: [], next_cursor: null };
        if (path.includes("?query=")) return { items: [], next_cursor: null };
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

test("administrators load series without waiting for unmatched files", async () => {
  const pending = deferred<unknown>();
  const paths: string[] = [];
  const entry = { item: { id: "unmatched", title: "Unmatched" }, reason: "missing_series" };
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        paths.push(path);
        if (path.endsWith("/reviews")) return pending.promise;
        if (path.includes("/reviews?")) return { items: [], next_cursor: null };
        return { items: [detail("series").series], next_cursor: null };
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
  pending.resolve({ items: [entry], next_cursor: "next" });
  await loading;
  assert.deepEqual(model.getSnapshot().reviews, [entry]);
  await model.moreReviews();
  assert.equal(paths.at(-1), "/api/v1/television/reviews?cursor=next");
  assert.equal(model.getSnapshot().reviewCursor, null);
});

test("on-demand reviews discard responses and errors after a scope clear", async () => {
  for (const fail of [false, true]) {
    const pending = deferred<unknown>();
    const model = new TelevisionLibrary({ request: () => pending.promise } as unknown as Api, true);
    const loading = model.reviews();
    model.clear();
    if (fail) pending.reject(new Error("obsolete review error"));
    else pending.resolve({ items: [{ item: { id: "old" } }], next_cursor: "old" });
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
        return { items: [], next_cursor: null };
      },
    } as unknown as Api,
    true,
  );
  await model.assign("item", {
    series_id: "series",
    series_title: null,
    season: 1,
    episode_numbers: [1],
    absolute_episode_numbers: [],
  });
  assert.equal(paths.length, 3);
  assert.equal(paths[0], "/api/v1/television/items/item/match");
  assert(paths[1].startsWith("/api/v1/television/series?"));
  assert.equal(paths[2], "/api/v1/television/reviews");
});

test("custom order pagination keeps repeated canonical episodes and binds its revision", async () => {
  const paths: string[] = [];
  const model = new TelevisionLibrary(
    {
      request: async (path: string) => {
        paths.push(path);
        if (path.endsWith("/orders"))
          return [{ id: "story", series_id: "series", name: "Story", revision: 7, entry_count: 2 }];
        if (path.includes("/episodes?"))
          return {
            items: [{ id: "same", occurrence_id: path.includes("cursor=") ? "second" : "first" }],
            next_cursor: path.includes("cursor=") ? null : "page",
            order_revision: 7,
          };
        return { ...detail("series"), selected_order: { basis: null, order_id: "story" } };
      },
    } as unknown as Api,
    false,
  );
  await model.select("series");
  await model.moreEpisodes();
  assert.deepEqual(
    model.getSnapshot().episodes.map((e) => e.occurrence_id),
    ["first", "second"],
  );
  assert.ok(
    paths.every(
      (path) => !path.includes("/episodes?") || path.includes("order_id=story&order_revision=7"),
    ),
  );
});

test("catalog editor reads reject stale scope while inputs preserve explicit numbering", async () => {
  const delayed = deferred<unknown>();
  const model = new TelevisionLibrary(
    {
      request: async (path: string) =>
        path.endsWith("/orders")
          ? []
          : path.includes("/episodes?")
            ? { items: [], next_cursor: null }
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
    absolute_number: 14,
    title: "Title",
    air_date: "2028-02-29",
  });
  assert.throws(() => expectedEpisode("1", "2", "", "", "2027-02-29"), /YYYY-MM-DD/);
  assert.throws(() => expectedEpisode("", "2", "", "", ""), /season and episode/);
  assert.equal(orderEntry("2", "1", "Group", false, ["first", "second"]).episode_ids.length, 2);
});

test("series cards shorten complete episode counts", () => {
  assert.equal(
    seriesCardMeta({ available_count: 25, episode_count: 25, genres: ["Animation", "Drama"] }),
    "25 episodes · Animation",
  );
  assert.equal(
    seriesCardMeta({ available_count: 3, episode_count: 12, genres: [] }),
    "3/12 episodes",
  );
});
