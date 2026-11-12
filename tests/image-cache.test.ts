import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "../packages/sdk/src/index.ts";
import {
  cachedImage,
  clearImageCache,
  imageCacheKey,
  imageRefreshMs,
  installImageStore,
  type CachedImage,
} from "../packages/features/src/image-cache.ts";
import { artworkRefreshedLabel } from "../packages/features/src/artwork-refresh.ts";

function memoryStore() {
  const entries = new Map<string, CachedImage<unknown>>();
  return {
    entries,
    store: {
      read: async (key: string) => entries.get(key) ?? null,
      write: async (key: string, image: CachedImage<unknown>) => void entries.set(key, image),
      clear: async () => entries.clear(),
    },
  };
}

const isImage = (value: unknown): value is { data_url: string } =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as { data_url?: unknown }).data_url === "string";

function api(unlocked = false) {
  return {
    origin: "https://media.example",
    identity: { profile_id: "profile", permissions_version: "7", unlocked },
  } as unknown as Api;
}

test("images are reused until they are outdated and kept when refreshing fails", async () => {
  const { entries, store } = memoryStore();
  installImageStore(store);
  const key = imageCacheKey(api(), "artwork", "movie", "id", "poster", "f")!;
  assert.equal(key, "https://media.example|profile|7|artwork|movie|id|poster|f");
  let loads = 0;
  const load = async () => ({ data_url: `image-${++loads}` });
  const start = 1_000_000;
  assert.deepEqual(await cachedImage(key, isImage, load, start), { data_url: "image-1" });
  assert.deepEqual(await cachedImage(key, isImage, load, start + 1000), { data_url: "image-1" });
  assert.equal(loads, 1);
  const later = start + imageRefreshMs + 1;
  assert.deepEqual(await cachedImage(key, isImage, load, later), { data_url: "image-2" });
  assert.equal(entries.get(key)?.refreshed_at, later);
  const offline = async () => {
    throw new Error("offline");
  };
  assert.deepEqual(await cachedImage(key, isImage, offline, later + imageRefreshMs + 1), {
    data_url: "image-2",
  });
  await assert.rejects(cachedImage("missing", isImage, offline, later));
  assert.equal(await cachedImage(key, isImage, async () => null as never, later * 3), null);
  assert.deepEqual(entries.get(key)?.value, { data_url: "image-2" });
  await clearImageCache();
  assert.equal(entries.size, 0);
  assert.equal(imageCacheKey(api(true), "artwork"), null);
  installImageStore(null);
  assert.equal(imageCacheKey(api(), "artwork"), null);
});

test("refresh times read naturally", () => {
  const now = Date.parse("2026-11-12T12:00:00Z");
  assert.equal(artworkRefreshedLabel("2026-11-12T08:00:00Z", now), "Updated today");
  assert.equal(artworkRefreshedLabel("2026-11-11T08:00:00Z", now), "Updated yesterday");
  assert.equal(artworkRefreshedLabel("2026-11-02T08:00:00Z", now), "Updated 10 days ago");
  assert.equal(artworkRefreshedLabel(null, now), null);
});
