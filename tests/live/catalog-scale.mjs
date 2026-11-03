import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { withLiveSession } from "./session.mjs";

const output = "test-results/catalog-scale";
await mkdir(output, { recursive: true });
await withLiveSession(async ({ api, token }) => {
  const series = (await api("/api/v1/television/series?query=Fleabag")).items[0];
  assert(series);
  const detail = await api(`/api/v1/television/series/${series.id}`);
  assert(detail.seasons.length >= 2);
  const browser = await chromium.launch({ channel: "msedge", headless: true });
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
  try {
    await page.goto("http://127.0.0.1:43991/");
    await page.getByLabel("Search", { exact: true }).fill(series.title);
    const card = page
      .locator("article.catalog-card")
      .filter({ has: page.getByRole("heading", { name: series.title, exact: true }) });
    await card.getByRole("button", { name: "Episodes", exact: true }).click();
    const seasons = page.getByRole("group", { name: "Season", exact: true });
    await expect(seasons.getByRole("button", { name: "Season 1", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const first = await api(`/api/v1/television/series/${series.id}/episodes?order=aired&season=1`);
    await expect(page.locator(".episode-row")).toHaveCount(first.items.length);
    await seasons.getByRole("button", { name: "Season 2", exact: true }).click();
    await expect(seasons.getByRole("button", { name: "Season 2", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(page.locator(".episode-open").first()).toHaveAccessibleName(
      /^Play Season 2, episode/,
    );
    const watched = page
      .locator(".episode-row")
      .first()
      .getByRole("button", { name: "Mark watched", exact: true });
    await watched.click();
    await expect(
      page
        .locator(".episode-row")
        .first()
        .getByRole("button", { name: "Mark unwatched", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await page.screenshot({ path: `${output}/series-desktop.png`, fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await seasons.getByRole("button", { name: "Season 1", exact: true }).click();
    await expect(page.locator(".episode-open").first()).toHaveAccessibleName(
      /^Play Season 1, episode/,
    );
    await page.screenshot({ path: `${output}/series-mobile.png`, fullPage: true });
    await seasons.getByRole("button", { name: "All seasons", exact: true }).click();
    await expect(page.locator(".episode-row")).toHaveCount(series.episode_count);
    await expect(page.getByRole("combobox", { name: "Order", exact: true })).toBeEnabled();
    const sessionResponse = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback/sessions") &&
        response.request().method() === "POST",
    );
    await page.locator(".episode-open").first().click();
    const session = await sessionResponse;
    assert.equal(session.status(), 200, await session.text());
    console.log("Playback plan", JSON.stringify((await session.json()).plan));
    const video = page.getByRole("main", { name: "Video player" }).locator("video");
    await expect
      .poll(() => video.evaluate((video) => video.readyState >= 3 && video.currentTime > 0), {
        timeout: 60000,
      })
      .toBe(true);
    assert.deepEqual(errors, []);
    const report = {
      series: series.title,
      defaultSeason: 1,
      seasonSwitching: true,
      watchedControl: true,
      allSeasons: true,
      mobileOverflow: false,
      episodePlayback: true,
      pageErrors: errors,
    };
    await writeFile(`${output}/ui-verification.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } catch (error) {
    console.log("Player state", await page.locator("main").innerText());
    console.log(
      "Video state",
      await page.locator("video").evaluateAll((videos) =>
        videos.map((video) => ({
          readyState: video.readyState,
          currentTime: video.currentTime,
          paused: video.paused,
          error: video.error?.message,
        })),
      ),
    );
    throw error;
  } finally {
    await browser.close();
  }
});
