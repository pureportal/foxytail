import assert from "node:assert/strict";
import test from "node:test";
import {
  MusicLibrary,
  albumDuration,
  trackDuration,
  trackSeconds,
} from "../packages/features/src/music-library.ts";
import type { Api } from "@foxytail/sdk";
import type { MusicTrackPage } from "@foxytail/contracts";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}

function detail(id: string) {
  return {
    release: {
      id,
      libraryId: "library",
      groupId: "group",
      title: id,
      edition: null,
      catalogNumber: null,
      label: null,
      year: null,
      externalId: null,
      artists: [],
      trackCount: 2,
      discCount: 1,
    },
    discs: [],
  };
}

test("a slow album response cannot replace a later selection or a cleared profile", async () => {
  const first = deferred<ReturnType<typeof detail>>();
  const api = {
    request: async (path: string) =>
      path.endsWith("/tracks")
        ? { items: [], nextCursor: null }
        : path.endsWith("/first")
          ? first.promise
          : detail("second"),
  } as unknown as Api;
  const library = new MusicLibrary(api);
  const pending = library.selectRelease("first");
  await library.selectRelease("second");
  assert.equal(library.getSnapshot().loading, false);
  first.resolve(detail("first"));
  await pending;
  assert.equal(library.getSnapshot().selected?.release.id, "second");
  const late = deferred<ReturnType<typeof detail>>();
  const other = new MusicLibrary({
    request: async (path: string) =>
      path.endsWith("/tracks") ? { items: [], nextCursor: null } : late.promise,
  } as unknown as Api);
  const selecting = other.selectRelease("first");
  other.closeRelease();
  assert.equal(other.getSnapshot().loading, false);
  late.resolve(detail("first"));
  await selecting;
  assert.equal(other.getSnapshot().selected, null);
  assert.deepEqual(other.getSnapshot().tracks, []);
});

test("music browsing rejects repeated cursors without appending the same page", async () => {
  const library = new MusicLibrary({
    request: async (path: string) =>
      path.includes("/artists")
        ? { items: [{ id: "artist", name: "Artist" }], nextCursor: "repeated" }
        : { items: [], nextCursor: null },
  } as unknown as Api);
  await library.refresh();
  await assert.rejects(library.moreArtists(), /Refresh music/);
  assert.equal(library.getSnapshot().artists.length, 1);
  assert.equal(library.getSnapshot().loading, false);
});

test("album playback reads every ordered page and rejects cycling cursors", async () => {
  const paths: string[] = [];
  let cycling = false;
  const api = {
    request: async (path: string) => {
      paths.push(path);
      if (!path.includes("/tracks")) return detail("album");
      if (!path.includes("limit=100")) return { items: [], nextCursor: null };
      return {
        items: [
          { item: { id: path.includes("cursor=") ? "third" : "first" } },
          { item: { id: path.includes("cursor=") ? "fourth" : "second" } },
        ],
        nextCursor: path.includes("cursor=") && !cycling ? null : "next",
      };
    },
  } as unknown as Api;
  const library = new MusicLibrary(api);
  await library.selectRelease("album");
  assert.deepEqual(await library.albumItems(), ["first", "second", "third", "fourth"]);
  assert.equal(paths.filter((path) => path.includes("limit=100")).length, 2);
  cycling = true;
  await assert.rejects(library.albumItems(), /Refresh music/);
});

test("changing albums while collecting a queue prevents stale playback", async () => {
  const page = deferred<MusicTrackPage>();
  const api = {
    request: async (path: string) =>
      path.includes("limit=100")
        ? page.promise
        : path.endsWith("/tracks")
          ? { items: [], nextCursor: null }
          : detail(path.endsWith("/new") ? "new" : "old"),
  } as unknown as Api;
  const library = new MusicLibrary(api);
  await library.selectRelease("old");
  const collecting = library.albumItems();
  await library.selectRelease("new");
  page.resolve({ items: [], nextCursor: null });
  await assert.rejects(collecting, /selected album changed/);
});

test("obsolete album failures are discarded and current failures release controls", async () => {
  const first = deferred<ReturnType<typeof detail>>();
  const api = {
    request: async (path: string) =>
      path.endsWith("/tracks")
        ? { items: [], nextCursor: null }
        : path.endsWith("/first")
          ? first.promise
          : path.endsWith("/broken")
            ? Promise.reject(new Error("unavailable"))
            : detail("second"),
  } as unknown as Api;
  const library = new MusicLibrary(api);
  const pending = library.selectRelease("first");
  await library.selectRelease("second");
  first.reject(new Error("Retired request"));
  await pending;
  assert.equal(library.getSnapshot().selected?.release.id, "second");
  await assert.rejects(library.selectRelease("broken"), /unavailable/);
  assert.equal(library.getSnapshot().loading, false);
});

test("album metadata browses by artist, genre, label and year and lists more by the album artist", async () => {
  const paths: string[] = [];
  const credit = {
    artistId: "artist",
    name: "Ensemble",
    role: "album_artist",
    position: 0,
    joinphrase: "",
  };
  const api = {
    request: async (path: string) => {
      paths.push(path);
      if (path === "/api/v1/artists/artist") return { id: "artist", name: "Ensemble" };
      if (path.endsWith("/tracks")) return { items: [], nextCursor: null };
      if (path.startsWith("/api/v1/albums/"))
        return { ...detail("album"), release: { ...detail("album").release, artists: [credit] } };
      return {
        items: [{ id: "album" }, { id: "other" }],
        nextCursor: null,
      };
    },
  } as unknown as Api;
  const library = new MusicLibrary(api);
  await library.selectRelease("album");
  assert.deepEqual(
    library.getSnapshot().related.map((release) => release.id),
    ["other"],
  );
  assert(paths.includes("/api/v1/albums?artistId=artist&limit=13"));
  await library.browse({ genre: "Jazz", year: 2026 });
  assert.equal(paths.at(-1), "/api/v1/albums?genre=Jazz&year=2026");
  assert.equal(library.getSnapshot().selected, null);
  await library.browse({ label: "Blue Note" });
  assert.equal(paths.at(-1), "/api/v1/albums?genre=Jazz&label=Blue+Note&year=2026");
  await library.openArtist("artist");
  assert.equal(paths.at(-1), "/api/v1/albums?artistId=artist");
  assert.equal(library.getSnapshot().genre, "");
  assert.equal(library.getSnapshot().artist?.name, "Ensemble");
});

test("track and album lengths read like a player", () => {
  assert.equal(trackDuration(65.4), "1:05");
  assert.equal(trackDuration(3725), "1:02:05");
  assert.equal(trackDuration(null), null);
  assert.equal(trackSeconds({ metadata: { duration: "238.5" } } as never), 238.5);
  assert.equal(trackSeconds({ metadata: {} } as never), null);
  const track = (duration: number) =>
    ({ item: { metadata: { duration: String(duration) } } }) as never;
  assert.equal(albumDuration([track(1500), track(1320)]), "47 min");
  assert.equal(albumDuration([track(3000), track(1500)]), "1 h 15 min");
  assert.equal(albumDuration([track(20)]), null);
});
