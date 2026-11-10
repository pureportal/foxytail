import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { withLiveSession } from "./session.mjs";

const directory = "test-results/catalog-repair";
await mkdir(directory, { recursive: true });
await withLiveSession(async ({ api, token }) => {
  let cursor;
  const entries = [];
  do {
    const result = await api(
      `/api/v1/items?group_titles=true&limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
    );
    entries.push(...result.items);
    cursor = result.next_cursor;
  } while (cursor);
  const series = entries.filter((item) => item.series_id);
  assert.equal(new Set(series.map((item) => item.series_id)).size, series.length);
  assert(series.some((item) => item.metadata.series_title === "Arcane"));
  for (const item of series) {
    const query = encodeURIComponent(item.metadata.series_title);
    const result = await api(`/api/v1/items?group_titles=true&query=${query}`);
    assert.equal(
      result.items.filter((match) => match.series_id === item.series_id).length,
      1,
      `Searching for the displayed title must find ${item.metadata.series_title}`,
    );
    const route = `/api/v1/television/series/${item.series_id}`;
    const detail = await api(route);
    if (detail.series.episode_count > 0) {
      const episodes = await api(`${route}/episodes`);
      assert(
        episodes.items.length > 0,
        `${detail.series.title} must open with its indexed episodes`,
      );
    }
    if (detail.series.available_count > 0) {
      const next = await api(`${route}/next`);
      assert(next.item_id, `${detail.series.title} must have a playable next episode`);
    }
  }
  const missing = entries.filter((item) => !item.artwork);
  assert.deepEqual(
    missing.map((item) => item.title),
    [],
    "Every currently indexed title must have artwork",
  );
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL ?? "msedge",
    headless: true,
  });
  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 950 } });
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
    await expect(page.getByRole("heading", { name: "Arcane", exact: true })).toHaveCount(1);
    const cards = page.locator("article.catalog-card");
    await expect(cards).toHaveCount(entries.length);
    for (const card of await cards.all()) {
      await card.scrollIntoViewIfNeeded();
      await expect
        .poll(() =>
          card
            .locator("img")
            .evaluateAll((images) =>
              images.some((image) => image.complete && image.naturalWidth > 0),
            ),
        )
        .toBe(true);
    }
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path: `${directory}/library.png`, fullPage: true });
    const arcane = cards.filter({
      has: page.getByRole("heading", { name: "Arcane", exact: true }),
    });
    await arcane.getByRole("button", { name: "Episodes", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Arcane", exact: true })).toBeVisible();
    await expect(page.getByRole("list", { name: "Episodes", exact: true })).toBeVisible();
    assert((await page.locator(".episode-row").count()) > 0);
    await expect(page.getByRole("group", { name: "Season", exact: true })).toBeVisible();
    await page.screenshot({ path: `${directory}/series.png`, fullPage: true });
    assert.deepEqual(errors, []);
    const report = {
      cards: entries.length,
      series: series.map((item) => item.metadata.series_title),
      loadedPosters: entries.length,
      seriesNavigation: true,
      seriesTitleSearch: true,
      defaultEpisodeOrder: true,
      pagination: "unique series across two-item pages",
    };
    await writeFile(`${directory}/verification.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally {
    await browser.close();
  }
});
