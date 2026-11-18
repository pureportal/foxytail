import assert from "node:assert/strict";
import test from "node:test";
import {
  browsingScope,
  readBrowsingPreference,
  rememberedSearch,
  saveBrowsingPreference,
} from "../apps/web/src/browsingPreferences.ts";

test("browsing preferences are isolated by server, account and profile", () => {
  const stored = new Map<string, string>();
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => {
      stored.set(key, value);
    },
  };
  const profile = { account_id: "account", profile_id: "profile" };
  const key = browsingScope("https://media.example", profile);
  assert(saveBrowsingPreference(key, "Movies", "?sort=added", storage));
  assert.equal(readBrowsingPreference(key, "Movies", storage), "?sort=added");
  for (const other of [
    browsingScope("https://other.example", profile),
    browsingScope("https://media.example", { ...profile, account_id: "other" }),
    browsingScope("https://media.example", { ...profile, profile_id: "other" }),
    browsingScope("https://media.example", null),
  ])
    assert.equal(readBrowsingPreference(other, "Movies", storage), null);
  assert(saveBrowsingPreference(key, "Movies", "", storage));
  assert.equal(readBrowsingPreference(key, "Movies", storage), "");
});

test("remembered filters retain order and selection without saving searches or detail context", () => {
  const related = encodeURIComponent(JSON.stringify({ field: "cast", value: "Someone" }));
  const search = `?sort=runtime&order=desc&genre=Drama&tag=space&status=unwatched&resolution=1080&q=private&related=${related}&cursor=old`;
  for (const screen of ["Movies", "Series"] as const) {
    const saved = new URLSearchParams(rememberedSearch(screen, search)!);
    assert.equal(saved.get("sort"), "runtime");
    assert.equal(saved.get("order"), "desc");
    assert.equal(saved.get("genre"), "Drama");
    assert.equal(saved.get("tag"), "space");
    assert.equal(saved.get("status"), "unwatched");
    assert.equal(saved.get("resolution"), "1080");
    for (const excluded of ["q", "related", "cursor"]) assert(!saved.has(excluded));
    assert.equal(rememberedSearch(screen, "?sort=invalid&resolution=999&library=bad"), "");
  }
  const books = new URLSearchParams(
    rememberedSearch("Books", "?sort=author&genre=Fantasy&view=series&q=private&read=file")!,
  );
  assert.equal(books.get("sort"), "author");
  assert.equal(books.get("genre"), "Fantasy");
  assert.equal(books.get("view"), "series");
  for (const excluded of ["q", "read"]) assert(!books.has(excluded));
  assert.equal(rememberedSearch("Settings", "?secret=value"), null);
});

test("unavailable or oversized preference storage does not prevent browsing", () => {
  const unavailable = {
    getItem: () => {
      throw new Error("Storage disabled");
    },
    setItem: () => {
      throw new Error("Storage full");
    },
  };
  assert.equal(readBrowsingPreference("scope", "Movies", unavailable), null);
  assert.equal(saveBrowsingPreference("scope", "Movies", "", unavailable), false);
  assert.equal(
    readBrowsingPreference("scope", "Movies", { ...unavailable, getItem: () => "x".repeat(4097) }),
    null,
  );
});
