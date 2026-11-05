import { test } from "@playwright/test";
import { layoutFixture } from "./support/layout-fixture";
import { checkRelatedTitles, installRelatedTitleFixtures } from "./support/related-titles";

for (const screen of ["Movies", "Series"] as const) {
  test(`${screen} browses cast and credits inclusively`, async ({ page }) => {
    await layoutFixture(page);
    await installRelatedTitleFixtures(page, screen);
    await page.goto("/movies");
    await page.setViewportSize({ width: 1280, height: 900 });
    await checkRelatedTitles(page, screen);
    await page.setViewportSize({ width: 320, height: 800 });
    await checkRelatedTitles(page, screen);
  });
}
