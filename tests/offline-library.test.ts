import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import type { OfflineDownload, OfflineMetadata } from "@foxytail/contracts";
import {
  OfflineLibrary,
  defaultOfflineSettings,
  offlineEntryLabel,
  offlineGroups,
  offlineTransfer,
  type OfflineChange,
  type OfflineEntry,
  type OfflineSettings,
  type OfflineStore,
} from "../packages/features/src/offline-library.ts";

type Call = { path: string; method?: string; body?: unknown };

function api(handler: (call: Call) => unknown, calls: Call[] = []): Api {
  const value = {
    request: async (path: string, method?: string, body?: unknown) => {
      calls.push({ path, method, body });
      return handler({ path, method, body });
    },
    sessionClient: () => value,
  };
  return value as unknown as Api;
}

function metadata(change: Partial<OfflineMetadata> = {}): OfflineMetadata {
  return {
    kind: "movie",
    title: "Title",
    year: null,
    overview: null,
    duration: 100,
    series: null,
    season: null,
    episode: null,
    release: null,
    disc: null,
    track: null,
    artist: null,
    movie_id: null,
    ...change,
  };
}

function download(itemId: string, change: Partial<OfflineDownload> = {}): OfflineDownload {
  return {
    id: `download-${itemId}`,
    item_id: itemId,
    file_id: `file-${itemId}`,
    source_fingerprint: "a".repeat(64),
    delivery: "original",
    state: "ready",
    progress: null,
    error: null,
    size: 1000,
    media_url: `https://media.example/${itemId}`,
    artwork_url: null,
    subtitles: [],
    expires_at: "2030-01-01T00:00:00Z",
    metadata: metadata(),
    ...change,
  };
}

class MemoryStore implements OfflineStore {
  items = new Map<string, OfflineEntry>();
  current: OfflineSettings = { ...defaultOfflineSettings };
  saved: OfflineDownload[] = [];
  async entries() {
    return [...this.items.values()];
  }
  async settings() {
    return this.current;
  }
  async updateSettings(settings: OfflineSettings) {
    this.current = settings;
  }
  async storage() {
    return { used: 0, free: null };
  }
  async save(owner: string, value: OfflineDownload) {
    this.saved.push(value);
    const previous = this.items.get(value.item_id);
    this.items.set(value.item_id, {
      item_id: value.item_id,
      download_id: value.id,
      owner,
      file_id: value.file_id,
      source_fingerprint: value.source_fingerprint,
      delivery: value.delivery,
      state: value.state === "preparing" ? "preparing" : "downloading",
      received: previous?.received ?? 0,
      size: value.size ?? null,
      preparation: value.progress ?? null,
      error: null,
      outdated: false,
      reported: false,
      added_at: previous?.added_at ?? "2026-11-08T00:00:00Z",
      metadata: value.metadata,
      progress: previous?.progress ?? null,
      artwork: null,
    });
  }
  async pause(itemId: string) {
    await this.update(itemId, { state: "paused" });
  }
  async remove(itemIds: string[]) {
    for (const id of itemIds) this.items.delete(id);
  }
  async update(itemId: string, change: OfflineChange) {
    const entry = this.items.get(itemId);
    if (entry) this.items.set(itemId, { ...entry, ...change });
  }
  subscribe() {
    return () => undefined;
  }
}

const capabilities = async () => ({
  containers: ["mp4"],
  video_codecs: ["h264"],
  audio_codecs: ["aac"],
  hdr: false,
  max_bitrate: 0,
  max_width: 3840,
  max_height: 2160,
});

test("saving applies the chosen quality once per title and owner", async () => {
  const store = new MemoryStore();
  store.current = { ...defaultOfflineSettings, quality: "720p" };
  const library = new OfflineLibrary(store, capabilities);
  await library.reload();
  const calls: Call[] = [];
  const client = api(({ body }) => download((body as { item_id: string }).item_id), calls);
  await library.add(client, "server:account", ["one", "two"]);
  await library.add(client, "server:account", ["one"]);
  assert.equal(calls.length, 2);
  const requested = calls[0]!.body as { capabilities: { max_width: number; max_height: number } };
  assert.equal(requested.capabilities.max_width, 1280);
  assert.equal(requested.capabilities.max_height, 720);
  assert.deepEqual(
    library.owned("server:account").map((entry) => entry.item_id),
    ["one", "two"],
  );
  assert.equal(library.owned("server:other").length, 0);
});

test("sync reports finished copies, removes revoked ones and keeps the newest progress", async () => {
  const store = new MemoryStore();
  const library = new OfflineLibrary(store, capabilities);
  await store.save("owner", download("kept"));
  await store.save("owner", download("revoked"));
  await store.save("owner", download("changed"));
  await store.update("kept", {
    state: "ready",
    progress: {
      item_id: "kept",
      position: 40,
      duration: 100,
      watched: false,
      updated_at: "2026-11-01T00:00:00Z",
    },
  });
  await store.update("changed", { state: "ready" });
  await library.reload();
  const calls: Call[] = [];
  const client = api(({ path }) => {
    if (path.endsWith("/complete")) return undefined;
    return {
      copies: [
        { item_id: "kept", status: "active" },
        { item_id: "revoked", status: "revoked" },
        { item_id: "changed", status: "changed" },
      ],
      progress: [
        {
          item_id: "kept",
          position: 70,
          duration: 100,
          watched: false,
          updated_at: "2026-11-02T00:00:00Z",
        },
      ],
    };
  }, calls);
  await library.sync(client, "owner");
  const completed = calls
    .filter((call) => call.path.endsWith("/complete"))
    .map((call) => call.path);
  assert.deepEqual(completed, [
    "/api/v1/offline/downloads/download-kept/complete",
    "/api/v1/offline/downloads/download-changed/complete",
  ]);
  const sent = calls.find((call) => call.path === "/api/v1/offline/sync")!.body as {
    progress: { position: number }[];
  };
  assert.equal(sent.progress[0]!.position, 40);
  assert.equal(store.items.has("revoked"), false);
  assert.equal(store.items.get("changed")!.outdated, true);
  assert.equal(store.items.get("kept")!.progress!.position, 70);
  assert.equal(store.items.get("kept")!.reported, true);
});

test("smart downloads replace a watched episode with the next one", async () => {
  const store = new MemoryStore();
  const library = new OfflineLibrary(store, capabilities);
  const episode = (number: number) =>
    metadata({
      kind: "series",
      title: `Episode ${number}`,
      series: { id: "series", title: "Show" },
      season: 1,
      episode: number,
    });
  await store.save("owner", download("first", { metadata: episode(1) }));
  await store.update("first", {
    state: "ready",
    reported: true,
    progress: {
      item_id: "first",
      position: 0,
      duration: 100,
      watched: true,
      updated_at: "2026-11-02T00:00:00Z",
    },
  });
  await library.reload();
  const client = api(({ path, body }) => {
    if (path === "/api/v1/offline/sync")
      return { copies: [{ item_id: "first", status: "active" }], progress: [] };
    if (path.startsWith("/api/v1/television/series/series/next"))
      return { item_id: "second", episode: null };
    if (path === "/api/v1/offline/downloads")
      return download((body as { item_id: string }).item_id, { metadata: episode(2) });
    return undefined;
  });
  await library.sync(client, "owner");
  assert.deepEqual([...store.items.keys()], ["second"]);
});

test("progress near the end marks a title watched and restarts it", async () => {
  const store = new MemoryStore();
  const library = new OfflineLibrary(store, capabilities);
  await store.save("owner", download("movie"));
  await library.saveProgress("movie", 95, 100);
  assert.equal(store.items.get("movie")!.progress!.watched, true);
  assert.equal(store.items.get("movie")!.progress!.position, 0);
  await library.saveProgress("movie", 30, 100);
  assert.equal(store.items.get("movie")!.progress!.watched, false);
});

test("groups collect episodes and album tracks in order", async () => {
  const store = new MemoryStore();
  await store.save(
    "owner",
    download("e2", {
      metadata: metadata({
        kind: "series",
        title: "Second",
        series: { id: "s", title: "Show" },
        season: 1,
        episode: 2,
      }),
    }),
  );
  await store.save(
    "owner",
    download("e1", {
      metadata: metadata({
        kind: "series",
        title: "First",
        series: { id: "s", title: "Show" },
        season: 1,
        episode: 1,
      }),
    }),
  );
  await store.save(
    "owner",
    download("t1", {
      metadata: metadata({
        kind: "music",
        title: "Song",
        release: { id: "r", title: "Album" },
        track: 3,
      }),
    }),
  );
  await store.save(
    "owner",
    download("m1", { metadata: metadata({ title: "Arrival", movie_id: "m" }) }),
  );
  const groups = offlineGroups(await store.entries());
  assert.deepEqual(
    groups.map((group) => [group.kind, group.title, group.entries.map((entry) => entry.item_id)]),
    [
      ["music", "Album", ["t1"]],
      ["movie", "Arrival", ["m1"]],
      ["series", "Show", ["e1", "e2"]],
    ],
  );
  assert.equal(offlineEntryLabel(groups[2]!.entries[0]!), "S1 · E1 · First");
  assert.equal(offlineEntryLabel(groups[0]!.entries[0]!), "3. Song");
  const entry = groups[1]!.entries[0]!;
  assert.equal(offlineTransfer({ ...entry, received: 250, size: 1000 }), 0.25);
  assert.equal(offlineTransfer({ ...entry, state: "ready" }), 1);
});
