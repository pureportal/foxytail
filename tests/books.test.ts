import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import type { Book, BookDetail } from "@foxytail/contracts";
import {
  Books,
  bookByline,
  bookFilterQuery,
  bookFormatLabel,
  defaultBookFilters,
  preferredFile,
  readingPercent,
  volumeLabel,
} from "../packages/features/src/books.ts";
import { isVideoKind, releaseFormatsFor } from "../packages/features/src/release-policy.ts";
import { bookFilters, bookSearch, readerFile } from "../apps/web/src/routes.ts";

function api(request: (path: string, method?: string, body?: unknown) => Promise<unknown>): Api {
  const value = { request, sessionClient: () => value };
  return value as unknown as Api;
}

const book = (id: string, extra: Partial<Book> = {}): Book => ({
  id,
  library_id: "library",
  title: `Title ${id}`,
  category: "book",
  authors: ["Ursula K. Le Guin"],
  series: null,
  volume: null,
  year: 1968,
  language: "en",
  genres: [],
  formats: ["epub"],
  protected: false,
  available: true,
  progress: null,
  ...extra,
});

test("book labels describe authors, series volumes, formats and reading progress", () => {
  assert.equal(bookByline(book("a")), "Ursula K. Le Guin");
  assert.equal(
    bookByline(book("b", { series: "Earthsea", volume: 2 })),
    "Ursula K. Le Guin — Earthsea · Vol. 2",
  );
  assert.equal(volumeLabel(2.5), "Vol. 2.5");
  assert.equal(bookFormatLabel("fbz"), "FB2 (zip)");
  assert.equal(bookFormatLabel("lrf"), "LRF");
  assert.equal(readingPercent(null), null);
  assert.equal(
    readingPercent({ locator: "", fraction: 0.996, finished: false, updated_at: "" }),
    99,
  );
  assert.equal(readingPercent({ locator: "", fraction: 0.2, finished: true, updated_at: "" }), 100);
});

test("filters round-trip through routes and become catalog queries", () => {
  const filters = {
    ...defaultBookFilters,
    category: "manga" as const,
    author: "Katsuhiro Otomo",
    series: "Akira",
    genres: ["Science Fiction"],
    status: "in_progress" as const,
  };
  const search = bookSearch("tetsuo", filters);
  assert.deepEqual(bookFilters(search), filters);
  const query = bookFilterQuery(filters);
  assert.equal(query.get("category"), "manga");
  assert.equal(query.get("series"), "Akira");
  assert.equal(query.get("sort"), "series");
  assert.equal(query.get("genres"), JSON.stringify(["Science Fiction"]));
  assert.equal(bookFilters("?category=poetry&view=series&sort=nope").category, "");
  assert.equal(bookFilters("?view=series").view, "series");
  assert.equal(
    readerFile("?read=0b9f2c1e-5d7a-4c3b-9e8f-1a2b3c4d5e6f"),
    "0b9f2c1e-5d7a-4c3b-9e8f-1a2b3c4d5e6f",
  );
  assert.equal(readerFile("?read=../etc"), null);
});

test("the preferred file skips unavailable and download-only formats", () => {
  const detail = {
    files: [
      { id: "djvu", format: "djvu", reader: "download", size: 1, pages: null, available: true },
      { id: "gone", format: "epub", reader: "reflowable", size: 1, pages: null, available: false },
      { id: "pdf", format: "pdf", reader: "pdf", size: 1, pages: 3, available: true },
    ],
  } as unknown as BookDetail;
  assert.equal(preferredFile(detail)?.id, "pdf");
});

test("series view loads series and marking a book read updates every visible copy", async () => {
  const calls: string[] = [];
  const model = new Books(
    api(async (path, method, body) => {
      calls.push(`${method ?? "GET"} ${path}`);
      if (path.startsWith("/api/v1/books/series"))
        return { items: [{ name: "Akira" }], next_cursor: "akira" };
      if (path.startsWith("/api/v1/books?")) return { items: [book("one")], next_cursor: null };
      if (path === "/api/v1/books/one")
        return { book: book("one"), volumes: [book("one")], files: [] };
      if (method === "PUT") return { ...(body as object), updated_at: "2030-01-01T00:00:00Z" };
      return undefined;
    }),
  );
  await model.refresh("", { ...defaultBookFilters, view: "series" });
  assert.equal(model.getSnapshot().series.length, 1);
  assert.equal(model.getSnapshot().seriesCursor, "akira");
  await model.refresh("", defaultBookFilters);
  await model.select("one");
  await model.markFinished(model.getSnapshot().selected!.book, true);
  const state = model.getSnapshot();
  assert.equal(state.books[0]!.progress?.finished, true);
  assert.equal(state.selected!.volumes[0]!.progress?.finished, true);
  await model.markFinished(state.selected!.book, false);
  assert.equal(model.getSnapshot().books[0]!.progress, null);
  assert(calls.includes("DELETE /api/v1/books/one/progress"));
});

test("book release searches offer no video or audio filters", () => {
  for (const kind of ["book", "children", "comic", "manga"]) {
    assert.equal(isVideoKind(kind), false);
    assert.deepEqual(releaseFormatsFor(kind), []);
  }
  assert.equal(isVideoKind("music"), false);
  assert.deepEqual(
    releaseFormatsFor("music").map((format) => format.id),
    ["any", "flac", "mp3"],
  );
  assert.equal(isVideoKind("anime"), true);
  assert.deepEqual(
    releaseFormatsFor("movie").map((format) => format.id),
    ["any", "video720p", "video1080p", "video2160p"],
  );
});
