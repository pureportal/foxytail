import { test, expect, type Page, openScreen } from "./fixtures";
import { mobileFixture } from "./support/mobile-fixture";

async function fitsViewport(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

for (const viewport of [
  { width: 320, height: 740 },
  { width: 390, height: 844 },
  { width: 740, height: 390 },
]) {
  test(`ordering stays visible with filters closed at ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mobileFixture(page);
    for (const [path, label, option, sort] of [
      ["movies", "Date added", "Playtime", "runtime"],
      ["series", "Date added", "Release year", "year"],
      ["discover", "Default order", "Highest rated", "rating"],
    ]) {
      await page.goto(`/${path}`);
      const order = page.getByRole("button", { name: `Order by: ${label}`, exact: true });
      await expect(order).toBeVisible();
      const filters = page.getByRole("button", { name: "Filters", exact: true });
      if (await filters.isVisible())
        await expect(filters).toHaveAttribute("aria-expanded", "false");
      await order.click();
      const menu = page.getByRole("menu", { name: "Order by", exact: true });
      await expect(menu).toBeVisible();
      const bounds = await menu.boundingBox();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.y).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
      await page.getByRole("menuitemradio", { name: option!, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`sort=${sort}`));
      await page.reload();
      await expect(
        page.getByRole("button", { name: `Order by: ${option}`, exact: true }),
      ).toBeVisible();
      expect(
        await page
          .locator(".order-menu-trigger > span")
          .evaluate(
            (element) => element.clientWidth <= 1 || element.scrollWidth <= element.clientWidth,
          ),
      ).toBe(true);
      await fitsViewport(page);
      await page.screenshot({
        path: test.info().outputPath(`${path}-${viewport.width}.png`),
        animations: "disabled",
      });
      if (await filters.isVisible()) {
        await filters.click();
        await expect(page.locator(".filter-sheet")).toBeVisible();
        if (viewport.width <= 600) {
          const controls = await page
            .locator(".filter-sheet select, .filter-sheet input")
            .evaluateAll((elements) =>
              elements
                .filter((element) => element.checkVisibility())
                .map((element) => {
                  const choice = ["checkbox", "radio"].includes((element as HTMLInputElement).type);
                  const target = choice ? (element.closest("label") ?? element) : element;
                  return {
                    choice,
                    height: target.getBoundingClientRect().height,
                    font: parseFloat(getComputedStyle(element).fontSize),
                  };
                }),
            );
          expect(
            controls.every(
              (control) => control.height >= 44 && (control.choice || control.font >= 16),
            ),
          ).toBe(true);
        }
        await fitsViewport(page);
      }
    }
  });
}

test("mobile library, music, requests, downloads and settings fit narrow screens", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const unhandled = await mobileFixture(page);
  for (const path of ["/", "/music", "/collections", "/requests", "/downloads", "/settings"]) {
    await page.goto(path);
    await expect(page.locator("main h1")).toBeVisible();
    if (path === "/downloads") {
      const row = page.locator(".download-row").first();
      await expect(row).toBeVisible();
      const title = await row.locator("h3").boundingBox();
      expect(title!.x + title!.width).toBeLessThanOrEqual(320);
      expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
      expect(
        await row
          .locator("button")
          .evaluateAll((buttons) =>
            buttons.every((button) => button.getBoundingClientRect().height >= 44),
          ),
      ).toBe(true);
    }
    if (path === "/music")
      expect(
        await page
          .locator(".music-navigation button")
          .evaluateAll((buttons) =>
            buttons.every((button) => button.getBoundingClientRect().height >= 44),
          ),
      ).toBe(true);
    await fitsViewport(page);
  }
  await openScreen(page, "Movies");
  await page.getByRole("button", { name: "Add title", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await fitsViewport(page);
  expect(unhandled).toEqual([]);
});
