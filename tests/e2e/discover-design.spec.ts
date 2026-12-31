import type { Locator } from "@playwright/test";
import { expect, test, type Page } from "./fixtures";
import { discoverFixture } from "./support/discover-fixture";

async function open(page: Page, url: string) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await discoverFixture(page);
  await page.goto(url);
  await expect(page.getByRole("region", { name: "Spotlight" })).toBeVisible();
}

async function box(locator: Locator) {
  return (await locator.boundingBox())!;
}

test("rows page with the mouse and keep an even rhythm", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/discover");
  const spotlight = await box(page.getByRole("region", { name: "Spotlight" }));
  const trending = page.getByRole("region", { name: "Trending", exact: true });
  expect((await box(trending)).y - (spotlight.y + spotlight.height)).toBeLessThanOrEqual(40);
  const back = trending.getByRole("button", { name: "Scroll Trending back" });
  const forward = trending.getByRole("button", { name: "Scroll Trending forward" });
  await expect(back).toBeDisabled();
  const strip = trending.getByRole("list");
  await forward.click();
  await expect.poll(() => strip.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
  await expect(back).toBeEnabled();
  await expect(trending.getByRole("button", { name: "See all", exact: true })).toBeVisible();
});

test("remote navigation moves between rows card by card", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/discover");
  const cards = page
    .getByRole("region", { name: "Trending", exact: true })
    .locator(".discover-card > button:first-child");
  await cards.nth(6).focus();
  await page.keyboard.press("ArrowDown");
  await expect(
    page
      .getByRole("region", { name: "Popular", exact: true })
      .locator(".discover-card > button:first-child:focus"),
  ).toHaveCount(1);
});

test("the spotlight holds its space while titles load", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await discoverFixture(page);
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/api/v1/featured-titles?**", async (route) => {
    await held;
    await route.fallback();
  });
  await page.goto("/discover?kind=music");
  const row = page.getByRole("region", { name: "Trending this week", exact: true });
  await expect(row).toBeVisible();
  const before = await box(row);
  release();
  await expect(page.getByRole("region", { name: "Spotlight" })).toBeVisible();
  expect(Math.abs((await box(row)).y - before.y)).toBeLessThanOrEqual(2);
});

for (const [device, viewport] of [
  ["desktop", { width: 1000, height: 800 }],
  ["phone", { width: 390, height: 844 }],
] as const)
  for (const query of ["", "?kind=books", "?kind=books&category=manga", "?kind=music"])
    test(`the spotlight keeps its height from title to title on a ${device} ${query}`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await discoverFixture(page);
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route("**/api/v1/featured-titles?**", async (route) => {
        await held;
        await route.fallback();
      });
      await page.goto(`/discover${query}`);
      const placeholder = await box(page.locator(".discover-spotlight-loading"));
      release();
      const spotlight = page.getByRole("region", { name: "Spotlight" });
      for (let slide = 1; slide <= 5; slide++) {
        const copy = spotlight.getByRole("group", { name: `${slide} of 5`, exact: true });
        await expect(copy).toBeVisible();
        const frame = await box(spotlight);
        expect(frame.height).toBe(placeholder.height);
        expect((await box(copy.getByRole("heading"))).y).toBeGreaterThanOrEqual(frame.y);
        const cover = copy.locator(".discover-spotlight-cover");
        if (await cover.count()) expect((await box(cover)).height).toBeGreaterThan(70);
        if (slide < 5)
          await spotlight.locator(".discover-spotlight-dots button").nth(slide).click();
      }
    });

test("a right click on the spotlight opens the title's actions", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page, "/discover");
  await page
    .getByRole("region", { name: "Spotlight" })
    .getByRole("heading", { level: 2 })
    .click({ button: "right" });
  await expect(page.getByRole("menuitem", { name: "Details", exact: true })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Request", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 320, height: 700 }, hasTouch: true, isMobile: true });

  for (const [url, current] of [
    ["/discover?kind=music", ["Music"]],
    ["/discover?kind=books&category=manga", ["Books", "Manga"]],
  ] as const)
    test(`keeps the chosen tabs and the spotlight readable for ${current.join(" ")}`, async ({
      page,
    }) => {
      await open(page, url);
      for (const [name, label] of [
        ["Media type", current[0]],
        ["Book types", current[1]],
      ] as const) {
        if (!label) continue;
        const nav = page.getByRole("navigation", { name, exact: true });
        const tab = await box(nav.getByRole("button", { name: label, exact: true }));
        const bounds = await box(nav);
        expect(tab.x).toBeGreaterThanOrEqual(bounds.x - 1);
        expect(tab.x + tab.width).toBeLessThanOrEqual(bounds.x + bounds.width + 1);
      }
      const spotlight = page.getByRole("region", { name: "Spotlight" });
      const cover = spotlight.locator(".discover-spotlight-cover");
      if (await cover.count()) {
        const art = await box(cover);
        const title = await box(spotlight.getByRole("heading", { level: 2 }));
        expect(title.y).toBeGreaterThanOrEqual(art.y + art.height);
      }
      await expect(
        page.getByRole("region").nth(1).getByRole("button", { name: "Scroll" }).first(),
      ).toBeHidden();
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      ).toBeLessThanOrEqual(0);
    });
});
