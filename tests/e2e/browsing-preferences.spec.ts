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
    await chooseOrder(page, "Recently added");
    await openScreen(page, "Series");
    await chooseOrder(page, "Year: newest");
    await openScreen(page, "Settings");
    await page.reload();
    await openScreen(page, "Movies");
    await expectOrder(page, "Recently added");
    await expect(page).toHaveURL(/genre=Drama/);
    await page.getByRole("button", { name: "Clear filters", exact: true }).click();
    await expect(page).not.toHaveURL(/genre=/);
    await expectOrder(page, "Recently added");
    await page.goto("/movies");
    await expectOrder(page, "Recently added");
    await page.goto("/movies?sort=year_asc");
    await expectOrder(page, "Year: oldest");
    await chooseOrder(page, "A–Z");
    await openScreen(page, "Settings");
    await page.reload();
    await openScreen(page, "Movies");
    await expectOrder(page, "A–Z");
    await openScreen(page, "Series");
    await expectOrder(page, "Year: newest");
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
  await chooseOrder(page, "Playtime: longest");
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
  await openScreen(page, "Library");
  await expect(
    page.getByRole("combobox", { name: "View", exact: true, includeHidden: true }),
  ).toBeAttached();
  if (!(await page.getByRole("combobox", { name: "View", exact: true }).isVisible()))
    await page.getByRole("button", { name: /^Filters/ }).click();
  await page.getByRole("combobox", { name: "View", exact: true }).selectOption("favorites");
  await expect(page).toHaveURL(/view=favorites/);
  await openScreen(page, "Settings");
  await page.reload();
  await openScreen(page, "Library");
  await expect(page).toHaveURL(/view=favorites/);
  await expect(page.getByRole("combobox", { name: "View", exact: true })).toHaveValue("favorites");
  profile = "second-profile";
  await page.goto("/movies");
  await expectOrder(page, "A–Z");
  await chooseOrder(page, "Year: newest");
  profile = "first-profile";
  await page.goto("/movies");
  await expectOrder(page, "Playtime: longest");
});
