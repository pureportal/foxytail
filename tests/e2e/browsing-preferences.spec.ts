import { test, expect, openScreen, type Page } from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";
import { installMultiFilterFixtures } from "./support/multi-filters";

async function chooseOrder(page: Page, name: string) {
  await expect(
    page.getByRole("button", { name: /^Order by:/, includeHidden: true }),
  ).toBeAttached();
  if (!(await page.getByRole("button", { name: /^Order by:/ }).isVisible()))
    await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("button", { name: /^Order by:/ }).click();
  await page.getByRole("menuitemradio", { name, exact: true }).click();
  await expect(page.getByRole("button", { name: `Order by: ${name}`, exact: true })).toBeVisible();
}

async function expectOrder(page: Page, name: string) {
  await expect(
    page.getByRole("button", { name: /^Order by:/, includeHidden: true }),
  ).toBeAttached();
  if (!(await page.getByRole("button", { name: /^Order by:/ }).isVisible()))
    await page.getByRole("button", { name: /^Filters/ }).click();
  await expect(page.getByRole("button", { name: `Order by: ${name}`, exact: true })).toBeVisible();
}

for (const width of [1280, 390]) {
  test(`last order and filters survive returning and reloading at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await layoutFixture(page);
    await installMultiFilterFixtures(page, "Movies");
    await installMultiFilterFixtures(page, "Series");
    await page.goto("/movies?genre=Drama");
    await chooseOrder(page, "Date added");
    await openScreen(page, "Series");
    await chooseOrder(page, "Release year");
    await openScreen(page, "Settings");
    await page.reload();
    await openScreen(page, "Movies");
    await expectOrder(page, "Date added");
    await expect(page).toHaveURL(/genre=Drama/);
    await page.getByRole("button", { name: "Clear all", exact: true }).click();
    await expect(page).not.toHaveURL(/genre=/);
    await expectOrder(page, "Date added");
    await page.goto("/movies");
    await expectOrder(page, "Date added");
    await page.goto("/movies?sort=year&order=asc");
    await expectOrder(page, "Release year");
    await expect(page.getByRole("button", { name: "Oldest first", exact: true })).toBeVisible();
    await chooseOrder(page, "Title");
    await openScreen(page, "Settings");
    await page.reload();
    await openScreen(page, "Movies");
    await expectOrder(page, "Title");
    await openScreen(page, "Series");
    await expectOrder(page, "Release year");
  });
}

test("browsing choices stay with their profile and view tabs survive reopening", async ({
  page,
}) => {
  await layoutFixture(page);
  await installMultiFilterFixtures(page, "Movies");
  let profile = "first-profile";
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        account_id: "layout-account",
        profile_id: profile,
        profile_name: profile,
        username: "layout-review",
        session_id: "layout-session",
        permissions_version: "1",
        admin: true,
        adult: false,
        child: false,
        pin: false,
        settings_approved: true,
        settings_until: new Date(Date.now() + 3_600_000).toISOString(),
        device_settings: "open",
        temporary: false,
        unlock_minutes: 15,
        unlocked: false,
        unlocked_until: null,
        csrf: "layout-csrf",
        server_time: new Date().toISOString(),
      },
    }),
  );
  await page.goto("/movies");
  await chooseOrder(page, "Playtime");
  await openScreen(page, "Music");
  await page
    .getByRole("navigation", { name: "Music views" })
    .getByRole("button", { name: "Tracks", exact: true })
    .click();
  await openScreen(page, "Collections");
  await page
    .getByRole("navigation", { name: "Saved views" })
    .getByRole("button", { name: "Watchlist", exact: true })
    .click();
  await page.reload();
  await expect(page.getByRole("heading", { name: "Watchlist", exact: true })).toBeVisible();
  await openScreen(page, "Music");
  await expect(
    page
      .getByRole("navigation", { name: "Music views" })
      .getByRole("button", { name: "Tracks", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  profile = "second-profile";
  await page.goto("/movies");
  await expectOrder(page, "Title");
  await chooseOrder(page, "Release year");
  profile = "first-profile";
  await page.goto("/movies");
  await expectOrder(page, "Playtime");
});
