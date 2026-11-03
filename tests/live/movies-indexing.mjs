import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { withLiveSession } from "./session.mjs";

const output = "test-results/catalog-scale";
await mkdir(output, { recursive: true });
await withLiveSession(async ({ api, db, token }) => {
  const baseline = (
    await db.query(
      "SELECT w.id FROM movie_works w WHERE EXISTS(SELECT 1 FROM movie_items m JOIN media_files f ON f.item_id=m.item_id WHERE m.movie_id=w.id AND f.available)",
    )
  ).rows;
  const movies = [];
  let cursor;
  do {
    const page = await api(`/api/v1/movies?limit=100${cursor ? `&cursor=${cursor}` : ""}`);
    movies.push(...page.items);
    assert.notEqual(page.next_cursor, cursor, "Pagination must advance");
    cursor = page.next_cursor;
  } while (cursor);
  const ids = new Set(movies.map((movie) => movie.id));
  assert.equal(ids.size, movies.length);
  assert(baseline.length >= 100);
  assert(
    baseline.every((movie) => ids.has(movie.id)),
    "Indexed movies must be reachable through pagination",
  );
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
    await context.addCookies([
      {
        name: "media_session",
        value: token,
        domain: "127.0.0.1",
        path: "/",
        httpOnly: true,
        sameSite: "Strict",
      },
    ]);
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("http://127.0.0.1:43991/");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Movies", exact: true })
      .click();
    const cards = page.getByRole("list", { name: "Movies", exact: true }).locator("li");
    await expect.poll(() => cards.count()).toBeGreaterThan(0);
    const firstPage = await cards.count();
    await page.getByRole("button", { name: "More movies", exact: true }).click();
    await expect.poll(() => cards.count()).toBeGreaterThan(firstPage);
    const target = movies.at(-1);
    await page.getByRole("searchbox", { name: "Search movies", exact: true }).fill(target.title);
    await page.getByRole("button", { name: "Search movies", exact: true }).click();
    const title = `${target.title}${target.year ? ` (${target.year})` : ""}`;
    await page
      .getByRole("list", { name: "Movies", exact: true })
      .getByRole("button", { name: title, exact: true })
      .first()
      .click();
    await expect(page.getByRole("heading", { name: target.title, exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Play/ }).first()).toBeEnabled();
    assert.deepEqual(errors, []);
    const report = {
      baselineMovies: baseline.length,
      paginatedMovies: movies.length,
      unique: true,
      uiPagination: true,
      searchedMovie: target.title,
      movieDetail: true,
      pageErrors: errors,
    };
    await writeFile(`${output}/movie-verification.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally {
    await browser.close();
  }
});
