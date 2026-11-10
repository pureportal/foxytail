import { test, expect, type Page, openScreen, showAdvancedSettings } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { layoutFixture } from "./support/layout-fixture";
import { designFixture } from "./support/design-fixture";

async function fitsViewport(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
    .toBe(true);
}

for (const width of [1440, 768, 390, 320]) {
  test(`layouts and navigation remain usable at ${width}px`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const unhandled = await layoutFixture(page);
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    const navigation = page.getByRole("navigation", { name: "Main", exact: true });
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Recently added movies", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("heading", { name: "Recently added music", exact: true }),
    ).toBeVisible();
    await expect(page.locator(".catalog-card")).toHaveCount(4);
    await fitsViewport(page);
    await page.screenshot({ path: testInfo.outputPath(`home-${width}.png`), fullPage: true });
    for (const screen of [
      "Movies",
      "Series",
      "Music",
      "Collections",
      "Requests",
      "Downloads",
      "Settings",
      "Home",
    ]) {
      const button = navigation.getByRole("button", {
        name: screen,
        exact: true,
        includeHidden: true,
      });
      await openScreen(page, screen);
      await expect(button).toHaveAttribute("aria-current", "page");
      await expect(page.getByRole("heading", { name: screen, exact: true }).first()).toBeVisible();
      if (screen === "Series") {
        await expect(page.getByRole("combobox", { name: "Type", exact: true })).toHaveCount(0);
      }
      await fitsViewport(page);
      if (["Movies", "Music", "Settings"].includes(screen)) {
        await page.screenshot({
          path: testInfo.outputPath(`${screen.toLowerCase()}-${width}.png`),
          fullPage: true,
        });
      }
      if (screen === "Music") {
        const queue = page
          .getByRole("navigation", { name: "Music views", exact: true })
          .getByRole("button", { name: "Queue", exact: true });
        await expect(queue).toBeInViewport({ ratio: 1 });
        await queue.focus();
        await page.keyboard.press("Enter");
        await expect(queue).toHaveAttribute("aria-current", "page");
      }
    }
    expect(unhandled).toEqual([]);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(errors).toEqual([]);
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
  });
}

test("compact controls retain names, filtering, favorites and modal keyboard focus", async ({
  page,
}) => {
  const unhandled = await layoutFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.locator(".catalog-card")).toHaveCount(4);
  const search = page.getByRole("searchbox", { name: "Search", exact: true });
  await search.fill("Nightfall");
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  const favorite = page.getByRole("button", { name: "Add Nightfall to favorites", exact: true });
  await page.locator(".catalog-card-art").hover();
  await favorite.click();
  await expect(
    page.getByRole("button", { name: "Remove Nightfall from favorites" }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Filters", exact: true }).click();
  await page.getByRole("combobox", { name: "View", exact: true }).selectOption("favorites");
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  const refresh = page.getByRole("button", { name: "Refresh", exact: true });
  await refresh.focus();
  await page.keyboard.press("Enter");
  await expect(refresh).toBeEnabled();
  await expect(page.locator(".catalog-card")).toHaveCount(1);
  const edit = page.getByRole("button", { name: "Edit metadata", exact: true });
  await page.locator(".catalog-card-art").hover();
  await edit.click();
  const dialog = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Nightfall");
  await fitsViewport(page);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await search.fill("no-matching-title");
  await expect(page.getByRole("heading", { name: "No matching items", exact: true })).toBeVisible();
  await page.locator(".empty-state").getByRole("button", { name: "Clear filters" }).click();
  await expect(page.locator(".catalog-card")).toHaveCount(4);
  expect(unhandled).toEqual([]);
});

test("library posters and protected access fit the desktop window", async ({ page }, testInfo) => {
  const unhandled = await designFixture(page, { adult: true, artwork: true });
  let finishFavorite!: () => void;
  const favoriteResponse = new Promise<void>((resolve) => {
    finishFavorite = resolve;
  });
  await page.route("**/api/v1/items/*/favorite", async (route) => {
    await favoriteResponse;
    await route.fallback();
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const first = page.getByRole("article", { name: "The Long Journey Home", exact: true });
  await expect(first.locator("img")).toBeVisible();
  const art = first.locator(".catalog-card-art");
  await expect.poll(async () => (await art.boundingBox())!.y).toBeLessThan(240);
  await expect(first).toBeInViewport({ ratio: 1 });
  await fitsViewport(page);
  await page.screenshot({ path: testInfo.outputPath("library-1280.png") });
  await first.getByRole("button", { name: "Details", exact: true }).focus();
  await page.keyboard.press("Tab");
  await expect(
    first.getByRole("button", { name: "More for The Long Journey Home", exact: true }),
  ).toBeFocused();
  await page.keyboard.press("Tab");
  const favorite = first.getByRole("button", { name: "Add The Long Journey Home to favorites" });
  await expect(favorite).toBeFocused();
  await expect(first.locator(".catalog-card-actions")).toHaveCSS("opacity", "1");
  await page.keyboard.press("Enter");
  const selectedFavorite = first.getByRole("button", {
    name: "Remove The Long Journey Home from favorites",
  });
  await expect(selectedFavorite).toHaveAttribute("aria-pressed", "true");
  await expect(selectedFavorite).toHaveAttribute("aria-disabled", "true");
  await expect(selectedFavorite).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(first.getByRole("checkbox")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(first.getByRole("checkbox")).not.toBeChecked();
  finishFavorite();
  await expect(first.getByRole("checkbox")).toHaveAttribute("aria-disabled", "false");
  await page.keyboard.press("Space");
  await expect(first.getByRole("checkbox")).toBeChecked();
  const unlock = page.getByRole("button", { name: "Unlock protected libraries", exact: true });
  await unlock.click();
  const dialog = page.getByRole("dialog", { name: "Unlock protected libraries", exact: true });
  const pin = dialog.getByLabel("PIN", { exact: true });
  await expect(pin).toBeFocused();
  await pin.fill("0000");
  await dialog.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Unlock", exact: true })).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(unlock).toBeFocused();
  await unlock.click();
  await expect(pin).toHaveValue("");
  await pin.fill("2468");
  await dialog.getByRole("button", { name: "Unlock", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const hide = page.getByRole("button", { name: "Hide protected libraries", exact: true });
  await expect(hide).toHaveAttribute("data-unlocked", "true");
  await hide.click();
  await expect(unlock).toBeVisible();
  expect(unhandled).toEqual([]);
});

test.describe("touch library", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  test("poster actions remain visible and tappable", async ({ page }, testInfo) => {
    const unhandled = await designFixture(page, { adult: true, artwork: true });
    await page.goto("/");
    const first = page.getByRole("article", { name: "The Long Journey Home", exact: true });
    await expect(first.locator("img")).toBeVisible();
    await expect(first.locator(".catalog-card-actions")).toHaveCSS("opacity", "1");
    await first.getByRole("button", { name: "Add The Long Journey Home to favorites" }).tap();
    await expect(
      first.getByRole("button", { name: "Remove The Long Journey Home from favorites" }),
    ).toHaveAttribute("aria-pressed", "true");
    await first.getByRole("checkbox").tap();
    await expect(first.getByRole("checkbox")).toBeChecked();
    await fitsViewport(page);
    await page.screenshot({ path: testInfo.outputPath("library-touch.png") });
    await page.setViewportSize({ width: 320, height: 844 });
    await fitsViewport(page);
    await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).tap();
    await expect(page.getByRole("dialog")).toBeInViewport({ ratio: 1 });
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    expect(unhandled).toEqual([]);
  });
});

test("settings tabs and add-title dialog support keyboard navigation on small screens", async ({
  page,
}, testInfo) => {
  const unhandled = await layoutFixture(page);
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  const navigation = page.getByRole("navigation", { name: "Main", exact: true });
  await openScreen(page, "Settings");
  await showAdvancedSettings(page);
  await page.getByRole("tab", { name: "Account", exact: true }).focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("tab", { name: "Appearance", exact: true })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  const libraries = page.getByRole("tab", { name: "Libraries", exact: true });
  await expect(libraries).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Libraries", level: 1 })).toBeVisible();
  await fitsViewport(page);
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  const trigger = page.getByRole("button", { name: "Scan schedule", exact: true }).first();
  await trigger.click();
  const schedule = page.getByRole("dialog", { name: "Scan schedule", exact: true });
  await expect(schedule.getByLabel("Automatic scans")).toBeEnabled();
  await fitsViewport(page);
  await page.screenshot({ path: testInfo.outputPath("scan-schedule-320.png"), fullPage: true });
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await navigation.getByRole("button", { name: "Movies", exact: true }).click();
  const addTitle = page.getByRole("button", { name: "Add title", exact: true });
  await addTitle.click();
  const dialog = page.getByRole("dialog", { name: "Add title", exact: true });
  await expect(dialog).toBeVisible();
  await fitsViewport(page);
  await page.keyboard.press("Escape");
  await expect(addTitle).toBeFocused();
  expect(unhandled).toEqual([]);
});

test("sign-in layout and labeled actions fit the live application at 320px", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 320, height: 844 });
  await page.goto("/");
  await expect(page.getByLabel("Username", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
  await fitsViewport(page);
  const servers = page.getByRole("button", { name: "Change server", exact: true });
  await servers.click();
  await expect(page.getByRole("heading", { name: "Connect to server", exact: true })).toBeVisible();
  await fitsViewport(page);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("sign-in-320.png"), fullPage: true });
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
});
