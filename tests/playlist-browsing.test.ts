import assert from "node:assert/strict";
import test from "node:test";
import { Api } from "../packages/sdk/src/index.ts";
import { Playlists } from "../packages/features/src/playlists.ts";

function response(value: unknown) {
  return { ok: true, status: 200, json: async () => value };
}

const first = Array.from({ length: 50 }, (_, index) => ({
  id: `playlist-${index}`,
  name: `Playlist ${index}`,
  kind: "manual",
  revision: 1,
}));
const last = [{ ...first[0], id: "last", name: "Last" }];

test("playlist pages replace rows and retain a selection outside the current page", async () => {
  const requests: URL[] = [];
  const model = new Playlists(
    new Api("https://media.example", "token", async (url) => {
      const address = new URL(url);
      requests.push(address);
      if (address.pathname.endsWith("/items")) return response({ items: [], next_cursor: null });
      if (address.pathname.endsWith("/playlists"))
        return response(
          address.searchParams.has("cursor")
            ? { items: last, next_cursor: null }
            : { items: first, next_cursor: "after-first" },
        );
      return response({ ...last[0], items: [], has_more: false });
    }),
  );
  await model.refresh();
  assert.equal(model.getSnapshot().playlists.length, 50);
  assert.equal(model.getSnapshot().playlistHasPrevious, false);
  await model.nextPlaylists();
  assert.deepEqual(model.getSnapshot().playlists, last);
  assert.equal(model.getSnapshot().playlistHasPrevious, true);
  assert.equal(model.getSnapshot().playlistNextCursor, null);
  await model.select("last");
  await model.previousPlaylists();
  assert.deepEqual(model.getSnapshot().playlists, first);
  assert.equal(model.getSnapshot().selectedId, "last");
  assert.equal(model.getSnapshot().selected?.name, "Last");
  await model.refresh();
  assert.equal(model.getSnapshot().selectedId, "last");
  assert.equal(model.getSnapshot().playlistLoading, false);
  assert(
    requests
      .filter((url) => url.pathname.endsWith("/playlists"))
      .every((url) => url.searchParams.get("limit") === "50"),
  );
});

test("new searches and retired scopes discard held playlist pages", async () => {
  let finish!: (value: ReturnType<typeof response>) => void;
  const model = new Playlists(
    new Api("https://media.example", "token", async (url) => {
      const address = new URL(url);
      if (address.pathname.endsWith("/items")) return response({ items: [], next_cursor: null });
      if (address.searchParams.get("cursor") || address.searchParams.get("query") === "held")
        return new Promise((resolve) => {
          finish = resolve;
        });
      return response(
        address.searchParams.get("query")
          ? { items: last, next_cursor: null }
          : { items: first, next_cursor: "after-first" },
      );
    }),
  );
  await model.refresh();
  const oldPage = model.nextPlaylists();
  model.setPlaylistSearch(" Last ");
  await model.searchPlaylists();
  assert.equal(model.getSnapshot().playlistQuery, "Last");
  assert.equal(model.getSnapshot().playlistHasPrevious, false);
  finish(response({ items: first, next_cursor: "obsolete" }));
  await oldPage;
  assert.deepEqual(model.getSnapshot().playlists, last);
  assert.equal(model.getSnapshot().playlistNextCursor, null);
  model.setPlaylistSearch("held");
  const oldScope = model.searchPlaylists();
  model.clear();
  finish(response({ items: first, next_cursor: "obsolete" }));
  await oldScope;
  assert.deepEqual(model.getSnapshot().playlists, []);
  assert.equal(model.getSnapshot().playlistSearch, "");
  assert.equal(model.getSnapshot().playlistQuery, "");
  assert.equal(model.getSnapshot().playlistLoading, false);
  assert.equal(model.getSnapshot().playlistHasPrevious, false);
  assert.equal(model.getSnapshot().playlistNextCursor, null);
});

test("failed and duplicate page advances preserve the current page for retry", async () => {
  let reject!: (error: Error) => void;
  let pageRequests = 0;
  const model = new Playlists(
    new Api("https://media.example", "token", async (url) => {
      const address = new URL(url);
      if (address.pathname.endsWith("/items")) return response({ items: [], next_cursor: null });
      if (!address.searchParams.has("cursor"))
        return response({ items: first, next_cursor: "next" });
      pageRequests++;
      if (pageRequests === 1)
        return new Promise((_, fail) => {
          reject = fail;
        });
      return response({ items: last, next_cursor: null });
    }),
  );
  await model.refresh();
  const failed = model.nextPlaylists();
  await model.nextPlaylists();
  assert.equal(pageRequests, 1);
  reject(new Error("Page unavailable"));
  await assert.rejects(failed, /Page unavailable/);
  assert.deepEqual(model.getSnapshot().playlists, first);
  assert.equal(model.getSnapshot().playlistNextCursor, "next");
  assert.equal(model.getSnapshot().playlistHasPrevious, false);
  assert.equal(model.getSnapshot().playlistLoading, false);
  await model.nextPlaylists();
  assert.equal(pageRequests, 2);
  assert.deepEqual(model.getSnapshot().playlists, last);
  assert.equal(model.getSnapshot().playlistHasPrevious, true);
});
