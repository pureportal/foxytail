import { test, expect } from "./fixtures";
import { checkMultiFilters, installMultiFilterFixtures } from "./support/multi-filters";

for (const screen of ["Movies", "Series"] as const) {
  for (const width of [1280, 320]) {
    test(`${screen} combines tags and genres at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await installMultiFilterFixtures(page, screen);
      await page.goto("/");
      await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
      await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
      await page.goto(`/${screen.toLowerCase()}`);
      await checkMultiFilters(page, screen);
    });
  }
}
