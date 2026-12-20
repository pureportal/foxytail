import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import type { MoviePlaybackInput } from "@foxytail/contracts";
import { Movies } from "../packages/features/src/movies.ts";
import { defaultMovieFilters } from "../packages/features/src/title-filters.ts";
import { titleStateChoices } from "../packages/features/src/title-state.ts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function api(request: (path: string, method?: string, body?: unknown) => Promise<unknown>): Api {
  const value = { request, sessionClient: () => value };
  return value as unknown as Api;
}
const detail = (id: string) => ({
  movie: { id },
  editions: [],
  selectedEditionId: `${id}-edition`,
});
const empty = () => ({ items: [], nextCursor: null });
const input: MoviePlaybackInput = {
  capabilities: { containers: ["mp4"], videoCodecs: ["h264"], audioCodecs: [] },
};

test("refreshing the open movie keeps its details mounted and retains them after a failed read", async () => {
  const held = deferred<unknown>();
  let reloading = false;
  const model = new Movies(
    api(async (path) => {
      if (path.includes("/versions")) return empty();
      return reloading ? held.promise : detail("movie");
    }),
  );
  await model.select("movie");
  const selected = model.getSnapshot().selected;
  reloading = true;
  const reload = model.select("movie");
  assert.equal(model.getSnapshot().selected, selected);
  assert.equal(model.getSnapshot().loading, true);
  held.reject(new Error("Connection interrupted"));
  await assert.rejects(reload, /Connection interrupted/);
  assert.equal(model.getSnapshot().selected, selected);
  assert.equal(model.getSnapshot().loading, false);
});

test("movie selection rejects late versions and errors from a previous selection", async () => {
  const held = deferred<unknown>();
  const model = new Movies(
    api(async (path) => {
      if (path.includes("/old/versions")) return held.promise;
      if (path.includes("/versions")) return empty();
      return detail(path.split("/").at(-1)!);
    }),
  );
  const old = model.select("old");
  await Promise.resolve();
  await model.select("new");
  held.reject(new Error("Private old response"));
  await old;
  assert.equal(model.getSnapshot().selected?.movie.id, "new");
  assert.deepEqual(model.getSnapshot().versions, []);
  assert.equal(model.getSnapshot().loading, false);
});

test("clearing a profile while capabilities load prevents a movie playback request", async () => {
  const held = deferred<MoviePlaybackInput>();
  const writes: string[] = [];
  const model = new Movies(
    api(async (path, method) => {
      if (method === "POST") writes.push(path);
      return path.includes("/versions") ? empty() : detail("movie");
    }),
  );
  await model.select("movie");
  const pending = model.playback(() => held.promise);
  model.clear();
  held.resolve(input);
  assert.equal(await pending, null);
  assert.deepEqual(writes, []);
  assert.equal(model.getSnapshot().selected, null);
});

test("a playback result or error cannot reopen a closed movie", async () => {
  for (const fail of [false, true]) {
    const held = deferred<unknown>();
    const model = new Movies(
      api(async (path, method) => {
        if (method === "POST") return held.promise;
        return path.includes("/versions") ? empty() : detail("movie");
      }),
    );
    await model.select("movie");
    const pending = model.playback(async () => input);
    await Promise.resolve();
    model.close();
    if (fail) held.reject(new Error("Old playback failure"));
    else held.resolve({ version: { fileId: "old" }, position: 2 });
    assert.equal(await pending, null);
    assert.equal(model.getSnapshot().selected, null);
  }
});

test("movie paging pins the library, query, and selected edition and rejects a stuck cursor", async () => {
  const paths: string[] = [];
  const model = new Movies(
    api(async (path) => {
      paths.push(path);
      if (path.includes("/versions")) return { items: [], nextCursor: "file" };
      if (path.startsWith("/api/v1/movies?")) return { items: [], nextCursor: "movie" };
      return detail("selected");
    }),
  );
  await model.refresh("A & B", { ...defaultMovieFilters, library: "library" });
  await assert.rejects(model.more("movies"), /did not advance/);
  assert.ok(
    paths.includes(
      "/api/v1/movies?query=A%20%26%20B&libraryId=library&sort=added&order=desc&cursor=movie",
    ),
  );
  await model.select("selected");
  await assert.rejects(model.more("versions"), /did not advance/);
  assert.ok(
    paths.includes("/api/v1/movies/selected/versions?editionId=selected-edition&cursor=file"),
  );
});

test("edition and matching writes report failed follow-up reads and release busy state", async () => {
  for (const matching of [false, true]) {
    let fail = false;
    const model = new Movies(
      api(async (path, method) => {
        if (method === "PUT" || method === "POST") {
          fail = true;
          return undefined;
        }
        if (fail) throw new Error("Reload failed");
        return path.includes("/versions") ? empty() : detail("movie");
      }),
    );
    await model.select("movie");
    await assert.rejects(
      matching
        ? model.match("item", { movieId: "movie", extraType: null, edition: null })
        : model.edition("edition"),
      /Reload failed/,
    );
    assert.equal(model.getSnapshot().busy, false);
  }
});

test("clearing during matching refresh prevents review reads in the old scope", async () => {
  const held = deferred<unknown>();
  const paths: string[] = [];
  const model = new Movies(
    api(async (path, method) => {
      paths.push(path);
      if (method === "POST") return undefined;
      if (path.startsWith("/api/v1/movies?")) return held.promise;
      return path.includes("/versions") ? empty() : detail("movie");
    }),
  );
  await model.select("movie");
  const pending = model.match("item", { movieId: "movie", extraType: null, edition: null });
  await Promise.resolve();
  model.clear();
  held.resolve(empty());
  await pending;
  assert.equal(paths.includes("/api/v1/movies/reviews"), false);
  assert.deepEqual(model.getSnapshot().movies, []);
});

test("title menus offer favorites and only the watch changes that apply", () => {
  const labels = (watched: boolean | null, started: boolean, favorite = false) =>
    titleStateChoices("movie", { favorite, watched, started }).map((choice) => choice.label);
  assert.deepEqual(labels(false, false), ["Add to favorites", "Mark as watched"]);
  assert.deepEqual(labels(false, true, true), [
    "Remove from favorites",
    "Mark as watched",
    "Reset watch state",
  ]);
  assert.deepEqual(labels(true, false), ["Add to favorites", "Reset watch state"]);
  assert.deepEqual(labels(null, false), [
    "Add to favorites",
    "Mark as watched",
    "Reset watch state",
  ]);
  assert.deepEqual(
    titleStateChoices("book", { favorite: false, watched: true, started: true }).map(
      (choice) => choice.label,
    ),
    ["Add to favorites", "Mark as unread"],
  );
});
