import assert from "node:assert/strict";
import test from "node:test";
import type { Api } from "@foxytail/sdk";
import { ApiError } from "../packages/sdk/src/index.ts";
import type { Book, BookDetail } from "@foxytail/contracts";
import {
  Books,
  bookByline,
  bookEditions,
  bookFilterQuery,
  bookFormatLabel,
  plainOverview,
  defaultBookFilters,
  preferredFile,
  preferredLanguage,
  readingPercent,
  resumeLocator,
  volumeLabel,
} from "../packages/features/src/books.ts";
import { BookProgressSaver } from "../packages/features/src/book-progress.ts";
import { ReadingPace, readingTimeLeft } from "../packages/features/src/reading-pace.ts";
import { isVideoKind } from "../packages/features/src/release-policy.ts";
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
  languages: ["en"],
  genres: [],
  formats: ["epub"],
  protected: false,
  available: true,
  favorite: false,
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
    year: 1988,
    publisher: "Kodansha",
    status: "in_progress" as const,
  };
  const search = bookSearch("tetsuo", filters);
  assert.deepEqual(bookFilters(search), filters);
  const query = bookFilterQuery(filters);
  assert.equal(query.get("year"), "1988");
  assert.equal(query.get("publisher"), "Kodansha");
  assert.equal(bookFilters("?year=99999").year, null);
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
    book: book("scan"),
    files: [
      { id: "djvu", format: "djvu", reader: "download", size: 1, pages: null, available: true },
      { id: "gone", format: "epub", reader: "reflowable", size: 1, pages: null, available: false },
      { id: "pdf", format: "pdf", reader: "pdf", size: 1, pages: 3, available: true },
    ],
  } as unknown as BookDetail;
  assert.equal(preferredFile(detail, null)?.id, "pdf");
});

test("each language edition opens its own file and resumes where the reader stopped", () => {
  const file = (id: string, format: string, language: string | null) => ({
    id,
    format,
    language,
    reader: format === "pdf" ? "pdf" : "reflowable",
    size: 1,
    pages: null,
    available: true,
  });
  const detail = (progress: Book["progress"]) =>
    ({
      book: book("hobbit", { languages: ["de", "en"], progress }),
      files: [file("de", "epub", "de"), file("en", "epub", "en"), file("scan", "pdf", null)],
    }) as unknown as BookDetail;
  const fresh = detail(null);
  assert.equal(preferredLanguage(fresh, ["fr", "de"]), "de");
  assert.equal(preferredLanguage(fresh, ["fr"]), "de");
  assert.equal(preferredFile(fresh, "en")?.id, "en");
  assert.deepEqual(
    bookEditions(fresh).map((edition) => [edition.language, edition.file.id]),
    [
      ["de", "de"],
      ["en", "en"],
    ],
  );
  const reading = detail({
    file_id: "en",
    locator: "epubcfi(/6/4)",
    fraction: 0.4,
    finished: false,
    updated_at: "",
  });
  assert.equal(preferredLanguage(reading, ["de"]), "en");
  assert.equal(resumeLocator(reading.book.progress, reading.files[1]!), "epubcfi(/6/4)");
  assert.equal(resumeLocator(reading.book.progress, reading.files[0]!), null);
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

test("book and music release searches are not video searches", () => {
  for (const kind of ["book", "children", "comic", "manga", "music"])
    assert.equal(isVideoKind(kind), false);
  assert.equal(isVideoKind("anime"), true);
});

test("a book lists more titles by its first author outside its own series", async () => {
  const calls: string[] = [];
  const model = new Books(
    api(async (path) => {
      calls.push(path);
      if (path === "/api/v1/books/dune")
        return {
          book: book("dune", { authors: ["Frank Herbert"], series: "Dune" }),
          volumes: [],
          files: [],
        };
      return {
        items: [
          book("dune", { series: "Dune" }),
          book("messiah", { series: "Dune" }),
          book("whipping-star", { series: null }),
        ],
        next_cursor: null,
      };
    }),
  );
  await model.select("dune");
  assert.deepEqual(
    model.getSnapshot().related.map((entry) => entry.id),
    ["whipping-star"],
  );
  assert.equal(calls[1], "/api/v1/books?author=Frank+Herbert&sort=year_desc&limit=13");
});

test("book overviews drop provider markdown", () => {
  assert.equal(
    plainOverview(
      "## Refactoring und Testen ### * Kommentare, Formatierung * Fehler-Handling Aber wenn der **Code nicht sauber** ist, hilft C# nicht.",
    ),
    "Refactoring und Testen • Kommentare, Formatierung • Fehler-Handling Aber wenn der Code nicht sauber ist, hilft C# nicht.",
  );
  assert.equal(plainOverview("A well-known - classic\n\nstory."), "A well-known - classic story.");
});

test("reading progress saves one at a time and retries until the server is reachable", async (context) => {
  context.mock.timers.enable({ apis: ["setTimeout"] });
  const settle = () => new Promise<void>((resolve) => setImmediate(resolve));
  const sent: unknown[] = [];
  const replies: (() => Promise<unknown>)[] = [];
  const saved: unknown[] = [];
  const failed: unknown[] = [];
  const saver = new BookProgressSaver(
    api((_path, _method, body) => {
      sent.push(body);
      return replies.shift()!();
    }),
    "book",
    (progress) => saved.push(progress),
    (error) => failed.push(error),
  );
  const position = (locator: string) => ({ locator, fraction: 0.5, finished: false });

  let release!: () => void;
  replies.push(() => new Promise((resolve) => (release = () => resolve({ locator: "a" }))));
  saver.queue(position("a"));
  context.mock.timers.tick(1500);
  saver.queue(position("b"));
  saver.flush();
  assert.equal(sent.length, 1);
  replies.push(() => Promise.reject(new TypeError("offline")));
  release();
  await settle();
  assert.deepEqual(sent, [position("a"), position("b")]);
  assert.deepEqual(saved, [{ locator: "a" }]);

  replies.push(() => Promise.resolve({ locator: "b" }));
  context.mock.timers.tick(10_000);
  await settle();
  assert.deepEqual(sent.at(-1), position("b"));
  assert.deepEqual(saved, [{ locator: "a" }, { locator: "b" }]);

  replies.push(() => Promise.reject(new ApiError("not_found", 404)));
  saver.queue(position("c"));
  saver.close();
  await settle();
  assert.equal(failed.length, 1);
  context.mock.timers.tick(10_000);
  assert.equal(sent.length, 4);
});

test("reading pace estimates the time left from steady page turns only", () => {
  const pace = new ReadingPace();
  const minute = 60_000;
  pace.record(0.1, 0);
  assert.equal(pace.minutesLeft(0.1), null);
  pace.record(0.11, minute);
  pace.record(0.5, 2 * minute);
  pace.record(0.12, 3 * minute);
  pace.record(0.13, 30 * minute);
  assert.equal(pace.minutesLeft(0.13), 87);
  pace.record(0.14, 31 * minute);
  assert.equal(pace.minutesLeft(0.14), 86);
  assert.equal(pace.minutesLeft(1), null);
  assert.equal(readingTimeLeft(43), "43 min left");
  assert.equal(readingTimeLeft(60), "1 h left");
  assert.equal(readingTimeLeft(135), "2 h 15 min left");
});
