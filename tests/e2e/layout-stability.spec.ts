import { enterCredentials, expect, signInAsAdmin, test } from "./fixtures";
import type { Locator, Page } from "@playwright/test";
import type { Item } from "@foxytail/contracts";
import { discoverFixture } from "./support/discover-fixture";
import { layoutFixture } from "./support/layout-fixture";
import { layoutShifts, recordLayoutShifts } from "./support/layout-shifts";

const pages = [
  "/",
  "/movies",
  "/movies/design-1",
  "/series",
  "/music",
  "/books",
  "/discover",
  "/coming-up",
  "/requests",
  "/downloads",
  "/collections",
  "/franchises",
  "/settings/account",
  "/settings/playback",
  "/settings/libraries",
  "/settings/storage",
  "/settings/downloader",
  "/settings/users",
  "/settings/notifications",
];

const startedMovie: Item = {
  id: "started",
  movieId: "started",
  libraryId: "films",
  title: "The Long Way",
  kind: "movie",
  metadata: { year: 2025 },
  duration: 7200,
  position: 480,
  protected: false,
};

async function holdsStill(page: Page, path: string) {
  let answered = 0;
  await page.route("**/api/v1/**", async (route) => {
    const delay = 60 + (answered++ % 5) * 90;
    await new Promise((resolve) => setTimeout(resolve, delay));
    await route.fallback();
  });
  await page.goto(path);
  await page.waitForLoadState("networkidle");
  await expect(page.locator(".skeleton, .spinner").first()).toHaveCount(0);
  expect(await layoutShifts(page)).toEqual([]);
}

async function staysPutOnError(page: Page, button: Locator) {
  const top = () =>
    button.evaluate(async (element) => {
      const entrances = document
        .getAnimations()
        .filter((animation) => Number.isFinite(animation.effect?.getComputedTiming().endTime));
      await Promise.allSettled(entrances.map((animation) => animation.finished));
      return element.getBoundingClientRect().top;
    });
  const before = await top();
  await button.click();
  await expect(page.locator("form").getByRole("alert")).toBeVisible();
  expect(Math.abs((await top()) - before)).toBeLessThan(1);
}

for (const size of [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
])
  test.describe(`on a ${size.name}`, () => {
    test.use({ viewport: { width: size.width, height: size.height } });
    for (const path of pages)
      test(`${path} holds still while it loads`, async ({ page }) => {
        await recordLayoutShifts(page);
        await (path === "/discover" ? discoverFixture(page) : layoutFixture(page));
        await holdsStill(page, path);
      });
    test("Home holds still with titles to continue", async ({ page }) => {
      await recordLayoutShifts(page);
      await layoutFixture(page);
      await page.route("**/api/v1/continue-watching-items*", (route) =>
        route.fulfill({ json: { items: [startedMovie], nextCursor: null } }),
      );
      await holdsStill(page, "/");
      await expect(
        page.getByRole("button", { name: "Resume The Long Way", exact: true }),
      ).toBeVisible();
    });
    test("a wrong password leaves the sign-in button in place", async ({ page }) => {
      await page.goto("/");
      await enterCredentials(page, undefined, "not the right password");
      await staysPutOnError(page, page.getByRole("button", { name: "Sign in", exact: true }));
    });
    test("a failed access token leaves its button in place", async ({ page }) => {
      await signInAsAdmin(page);
      await page.route("**/access-tokens", (route) =>
        route.request().method() === "POST"
          ? route.fulfill({ status: 500, json: { code: "internal" } })
          : route.fallback(),
      );
      await page.goto("/settings/access-tokens");
      await page.getByLabel("Name", { exact: true }).fill("Home script");
      await staysPutOnError(page, page.getByRole("button", { name: "Create token", exact: true }));
    });
  });
