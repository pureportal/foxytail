import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { ArtworkSelection } from "../packages/features/src/artwork-selection.ts";
import { Movies } from "../packages/features/src/movies.ts";
import { defaultMovieFilters } from "../packages/features/src/title-filters.ts";
import { MusicLibrary } from "../packages/features/src/music-library.ts";
import { withArtwork } from "../packages/features/src/artwork.ts";

const reference = { entity: "movie", id: "42", locale: "en" };
const artwork = { kind: "movie" as const, id: "movie", fingerprint: "a".repeat(64) };
const selection = {
  mode: "local",
  integrationId: null,
  reference: null,
  providers: [],
  artwork,
  scan: null,
  pending: null,
};
const provider = { mode: "provider" as const, integrationId: "provider", reference };
const ready = {
  id: "operation",
  status: "completed",
  result: { type: "artwork_updated", kind: "movie", id: "movie" },
};
const reply = (value: unknown) => ({ ok: true, status: 200, json: async () => value });
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

test("artwork choices pin the owning session and discard reads after clearing", async () => {
  const held = deferred<ReturnType<typeof reply>>();
  const api = new Api("https://media.example", "owner", async (url, options) => {
    assert.equal(url, "https://media.example/api/v1/artworks/movie/selection?kind=movie");
    assert.equal(options.headers?.Authorization, "Bearer owner");
    return held.promise;
  });
  const model = new ArtworkSelection(api, "movie", "movie");
  const loading = model.load();
  model.clear();
  held.resolve(reply(selection));
  assert.equal(await loading, false);
  assert.equal(model.getSnapshot().selection, null);
  assert.equal(model.getSnapshot().loading, false);
});

test("provider artwork publishes once and ignores concurrent submissions", async () => {
  const held = deferred<ReturnType<typeof reply>>();
  let writes = 0;
  const model = new ArtworkSelection(
    new Api("", null, async (_url, options) => {
      if (options.method === "PUT") {
        writes++;
        return held.promise;
      }
      return reply(_url.includes("/selection") ? { ...selection, mode: "provider" } : ready);
    }),
    "movie",
    "movie",
  );
  const applying = model.apply(provider);
  assert.equal(await model.apply(provider), false);
  held.resolve(reply({ operationId: "operation" }));
  assert.equal(await applying, true);
  assert.equal(writes, 1);
  assert.equal(model.getSnapshot().selection?.mode, "provider");
  assert.equal(model.getSnapshot().saving, false);
});

test("failed or mismatched provider results retain the last artwork choice", async () => {
  for (const result of [
    { status: "failed", error: { code: "unavailable", reason: "provider_artwork_unavailable" } },
    { ...ready, result: { ...ready.result, id: "other" } },
  ]) {
    const model = new ArtworkSelection(
      new Api("", null, async (url, options) =>
        reply(
          options.method === "PUT"
            ? { operationId: "operation" }
            : url.includes("/selection")
              ? selection
              : result,
        ),
      ),
      "movie",
      "movie",
    );
    await model.load();
    await assert.rejects(model.apply(provider));
    assert.equal(model.getSnapshot().selection?.artwork?.fingerprint, artwork.fingerprint);
    assert.equal(model.getSnapshot().selection?.mode, "local");
    assert.equal(model.getSnapshot().saving, false);
  }
});

test("cancelling an artwork operation cannot publish its late successful response", async () => {
  const polling = deferred<void>();
  const waiting = deferred<void>();
  let deleted = false;
  const model = new ArtworkSelection(
    new Api("", null, async (url, options) => {
      if (options.method === "PUT") return reply({ operationId: "operation" });
      if (options.method === "DELETE") {
        deleted = true;
        return { ...reply(null), status: 204 };
      }
      if (url.includes("/selection")) return reply(selection);
      return reply({ status: "working" });
    }),
    "movie",
    "movie",
    async () => {
      polling.resolve();
      await waiting.promise;
    },
  );
  const applying = model.apply(provider);
  await polling.promise;
  assert.equal(await model.cancel(), true);
  waiting.resolve();
  assert.equal(await applying, false);
  assert.equal(deleted, true);
  assert.equal(model.getSnapshot().selection?.mode, "local");
  assert.equal(model.getSnapshot().running, false);
});

test("reopening artwork resumes its existing operation without resubmitting", async () => {
  let reads = 0;
  const model = new ArtworkSelection(
    new Api("", null, async (url, options) => {
      assert.notEqual(options.method, "PUT");
      return reply(
        url.includes("/selection")
          ? { ...selection, pending: reads++ === 0 ? { id: "operation" } : null }
          : ready,
      );
    }),
    "movie",
    "movie",
  );
  assert.equal(await model.load(), true);
  assert.equal(reads, 2);
  assert.equal(model.getSnapshot().selection?.pending, null);
});

test("local artwork waits for the scan and reports a failed scan", async () => {
  for (const failed of [false, true]) {
    let reads = 0;
    const model = new ArtworkSelection(
      new Api("", null, async (_url, options) =>
        reply(
          options.method === "PUT"
            ? { operationId: null }
            : {
                ...selection,
                scan: { id: "scan", state: reads++ === 0 ? "queued" : failed ? "failed" : "done" },
              },
        ),
      ),
      "movie",
      "movie",
      async () => {},
    );
    if (failed)
      await assert.rejects(model.apply({ mode: "local" }), { code: "artwork_scan_failed" });
    else assert.equal(await model.apply({ mode: "local" }), true);
    assert.equal(reads, 2);
    assert.equal(model.getSnapshot().saving, false);
  }
});

test("artwork search appends pages and invalidates an edited query", async () => {
  const held = deferred<ReturnType<typeof reply>>();
  const queued = deferred<void>();
  let hit = 0;
  const model = new ArtworkSelection(
    new Api("", null, async (url) => {
      if (url.endsWith("/title-searches")) return reply({ id: `operation${++hit}` });
      if (hit === 3) {
        queued.resolve();
        return held.promise;
      }
      return reply({
        status: "completed",
        result: {
          type: "search",
          page: {
            page: hit,
            nextPage: hit + 1,
            items: [
              {
                title: `Film${hit}`,
                provider: "tmdb",
                reference: { ...reference, id: String(hit) },
              },
            ],
          },
        },
      });
    }),
    "movie",
    "movie",
  );
  const input = {
    integrationId: "provider",
    kind: "movie",
    query: "Film",
    locale: "en",
    entity: "movie",
    page: 1,
  };
  await model.search(input);
  await model.search({ ...input, page: 2 });
  assert.deepEqual(
    model.getSnapshot().page?.items.map((item) => item.title),
    ["Film1", "Film2"],
  );
  const pending = model.search({ ...input, page: 3 });
  await queued.promise;
  model.resetSearch();
  held.resolve(
    reply({ status: "completed", result: { type: "search", page: { page: 3, items: [] } } }),
  );
  await pending;
  assert.equal(model.getSnapshot().page, null);
  assert.equal(model.getSnapshot().searching, false);
});

test("artwork projections preserve selection, loaded versions and cursor without extra requests", async () => {
  let calls = 0;
  const stub = {
    request: async (url: string) => {
      calls++;
      if (url.includes("/versions"))
        return { items: [{ fileId: "file" }], nextCursor: "next-file" };
      if (url.includes("?")) return { items: [{ id: "movie" }], nextCursor: "next-movie" };
      return {
        movie: { id: "movie" },
        editions: [{ id: "edition" }],
        selectedEditionId: "edition",
      };
    },
  };
  const model = new Movies({ ...stub, sessionClient: () => stub } as unknown as Api);
  await model.refresh("Film", { ...defaultMovieFilters, library: "library" });
  await model.select("movie");
  const before = model.getSnapshot();
  const count = calls;
  model.updateArtwork("movie", artwork);
  const after = model.getSnapshot();
  assert.equal(after.selected?.movie.artwork, artwork);
  assert.equal(after.movies[0].artwork, artwork);
  assert.equal(after.versions, before.versions);
  assert.equal(after.selected?.editions, before.selected?.editions);
  assert.equal(after.movieCursor, before.movieCursor);
  assert.equal(after.versionCursor, before.versionCursor);
  assert.equal(calls, count);
  assert.equal(withArtwork(after.movies[0], "other", null), after.movies[0]);
});

test("album artwork updates preserve loaded tracks, discs and release paging", async () => {
  const model = new MusicLibrary({
    request: async (url: string) =>
      url.includes("/tracks")
        ? { items: [{ item: { id: "track" } }], nextCursor: "next-track" }
        : { release: { id: "album", artists: [] }, discs: [{ id: "disc" }] },
  } as unknown as Api);
  await model.selectRelease("album");
  const before = model.getSnapshot();
  model.updateArtwork("release", "album", { ...artwork, id: "album", kind: "release" });
  assert.equal(model.getSnapshot().selected?.release.artwork?.kind, "release");
  assert.equal(model.getSnapshot().tracks, before.tracks);
  assert.equal(model.getSnapshot().trackCursor, before.trackCursor);
  assert.equal(model.getSnapshot().selected?.discs, before.selected?.discs);
});
