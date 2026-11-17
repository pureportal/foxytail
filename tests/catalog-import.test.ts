import assert from "node:assert/strict";
import test from "node:test";
import type { Library } from "@foxytail/contracts";
import {
  catalogImportKind,
  catalogImportLibraries,
} from "../packages/features/src/catalog-import.ts";

const library = (id: string, kinds: string[]): Library => ({
  id,
  name: id,
  kinds,
  available: true,
  balanced: false,
  count: 0,
  folders: [],
  managed: true,
  protected: false,
});

test("catalog imports target libraries that hold the kind and file anime series as anime", () => {
  const movies = library("movies", ["movie"]);
  const shows = library("shows", ["series"]);
  const anime = library("anime", ["anime"]);
  const libraries = [movies, shows, anime, library("music", ["music"])];
  assert.deepEqual(
    catalogImportLibraries(libraries, "series").map((entry) => entry.id),
    ["shows", "anime"],
  );
  assert.deepEqual(
    catalogImportLibraries(libraries, "movie").map((entry) => entry.id),
    ["movies"],
  );
  assert.equal(catalogImportKind(anime, "series"), "anime");
  assert.equal(catalogImportKind(shows, "series"), "series");
  assert.equal(catalogImportKind(undefined, "series"), "series");
  assert.equal(catalogImportKind(movies, "movie"), "movie");
});
