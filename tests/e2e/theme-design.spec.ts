import { test, expect, type Page, openScreen, openSettingsPage } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import {
  defaultTheme,
  parseTheme,
  serializeTheme,
  themes,
  themeStorageKey,
} from "../../packages/design/src/index";
import { designFixture } from "./support/design-fixture";

const appearance = (page: Page) => page.getByRole("dialog", { name: "Appearance", exact: true });
async function openAppearance(page: Page) {
  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(appearance(page)).toBeVisible();
}
async function choose(page: Page, group: string, option: string) {
  await appearance(page)
    .getByRole("group", { name: group, exact: true })
    .getByRole("button", { name: option, exact: true })
    .click();
}
async function openAdvanced(page: Page) {
  await appearance(page).getByText("Advanced", { exact: true }).click();
}
function savedMotion(page: Page, motion: string) {
  return page.waitForRequest(
    (request) =>
      request.url().endsWith("/api/v1/settings/appearance") &&
      request.method() === "PUT" &&
      parseTheme(JSON.stringify(request.postDataJSON().theme)).layout.motion === motion,
  );
}
async function fits(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}

test("appearance saves to the profile, exports and imports", async ({ page }, testInfo) => {
  const unhandled = await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await dialog.getByRole("button", { name: "Midnight", exact: true }).click();
  await choose(page, "Navigation", "Top bar");
  await choose(page, "Spacing", "Compact");
  await choose(page, "Posters", "Large");
  await choose(page, "Corners", "Square");
  await choose(page, "Size", "Large");
  await choose(page, "Font", "Serif");
  await dialog.getByLabel("Backdrops", { exact: true }).uncheck();
  const stored = savedMotion(page, "reduced");
  await dialog.getByLabel("Reduce motion", { exact: true }).check();
  await stored;
  await expect(page.locator("html")).toHaveAttribute("data-navigation", "top");
  await expect(page.locator(".appearance-preview")).toHaveAttribute("data-navigation", "top");
  await openAdvanced(page);
  const downloadEvent = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export theme", exact: true }).click();
  const file = testInfo.outputPath("theme.json");
  await (await downloadEvent).saveAs(file);
  const exported = parseTheme(await readFile(file, "utf8"));
  expect(exported.layout).toEqual({
    navigation: "top",
    spacing: 80,
    radius: 4,
    posterWidth: 208,
    backdrops: false,
    motion: "reduced",
    rating: "off",
  });
  expect(exported.typography).toEqual({ scale: 115, family: "serif" });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Appearance", exact: true })).toBeFocused();
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-navigation", "top");
  await openAppearance(page);
  await expect(dialog.getByRole("button", { name: "Midnight", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await openAdvanced(page);
  await dialog.getByRole("button", { name: "Reset appearance", exact: true }).click();
  await dialog.getByLabel("Import theme", { exact: true }).setInputFiles(file);
  await expect(
    dialog.getByRole("group", { name: "Posters" }).getByRole("button", { name: "Large" }),
  ).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Import theme", { exact: true }).setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":2}'),
  });
  await expect(dialog.getByRole("alert")).toContainText("Invalid theme");
  const cached = await page.evaluate((key) => localStorage.getItem(key), themeStorageKey);
  expect(parseTheme(cached!)).toEqual(exported);
  await dialog.getByRole("button", { name: "Reset appearance", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Appearance");
  await expect(
    page.getByRole("tabpanel").getByRole("button", { name: "Ember", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(unhandled).toEqual([]);
});

test("advanced sliders set exact values and mark presets as custom", async ({ page }) => {
  await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  await openAdvanced(page);
  const dialog = appearance(page);
  await dialog.getByLabel(/Corner radius/).fill("17");
  await dialog.getByLabel(/Poster width/).fill("232");
  await expect(
    dialog.getByRole("group", { name: "Corners" }).getByRole("button", { name: "Custom" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("html")).toHaveCSS("--radius", "17px");
  await expect(page.locator("html")).toHaveCSS("--poster-width", "232px");
  await dialog.getByLabel(/Text size/).fill("120");
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.documentElement).fontSize))
    .toBe("19.2px");
});

test("accent swatches stay readable and custom accents are checked", async ({ page }) => {
  await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  const swatches = dialog.getByRole("group", { name: "Accent", exact: true });
  await swatches.getByRole("button").nth(2).click();
  await expect(swatches.getByRole("button").nth(2)).toHaveAttribute("aria-pressed", "true");
  await dialog.getByLabel("Custom accent", { exact: true }).fill("#111111");
  await expect(dialog.getByRole("alert")).toContainText("hard to read");
});

test("desktop theme export handles cancellation and save errors without changing appearance", async ({
  page,
}) => {
  await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await dialog.getByRole("button", { name: "Midnight", exact: true }).click();
  await openAdvanced(page);
  const calls: { command: string; args: { contents: string; fileName: string } }[] = [];
  let fail = false;
  await page.exposeFunction(
    "saveTheme",
    (command: string, args: { contents: string; fileName: string }) => {
      calls.push({ command, args });
      if (fail) throw new Error("Theme could not be saved. Choose another location and try again.");
    },
  );
  await page.evaluate(() => {
    const desktop = window as unknown as {
      __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<void> };
      saveTheme: (command: string, args: unknown) => Promise<void>;
    };
    desktop.__TAURI_INTERNALS__ = { invoke: (command, args) => desktop.saveTheme(command, args) };
  });
  const save = dialog.getByRole("button", { name: "Export theme", exact: true });
  await save.click();
  await expect.poll(() => calls.length).toBe(1);
  expect(calls[0].command).toBe("export_theme");
  expect(parseTheme(calls[0].args.contents).name).toBe("Midnight");
  expect(calls[0].args.fileName).toBe("midnight.foxytail.json");
  await expect(save).toBeEnabled();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  fail = true;
  await save.click();
  await expect(dialog.getByRole("alert")).toContainText("Choose another location");
  await expect(save).toBeEnabled();
  await expect(dialog.getByRole("button", { name: "Midnight", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

for (const width of [1440, 768, 390, 320]) {
  test(`media details and theme dialogs fit at ${width}px`, async ({ page }, testInfo) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const unhandled = await designFixture(page);
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await openScreen(page, "Movies");
    await expect(page.locator(".media-poster-art img")).toHaveCount(6);
    await page.screenshot({ path: testInfo.outputPath(`movies-${width}.png`), fullPage: true });
    await page.getByRole("button", { name: "The Long Journey Home (2025)", exact: true }).click();
    const hero = page.locator(".media-hero");
    await expect(
      hero.getByRole("heading", { name: "The Long Journey Home", exact: true }),
    ).toBeVisible();
    await expect(hero.getByRole("button", { name: "Play movie", exact: true })).toBeEnabled();
    await expect(hero.locator(".media-hero-backdrop img")).toBeVisible();
    await fits(page);
    const inSettings = width <= 380;
    const themes = inSettings
      ? page.getByRole("tabpanel", { name: "Appearance", exact: true })
      : appearance(page);
    if (inSettings) await page.goto("/settings/appearance");
    else await openAppearance(page);
    await themes.getByRole("button", { name: "Daylight", exact: true }).click();
    await fits(page);
    await page.screenshot({ path: testInfo.outputPath(`appearance-light-${width}.png`) });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
    await themes.getByLabel("Backdrops", { exact: true }).uncheck();
    if (inSettings) {
      await openScreen(page, "Movies");
      await page.getByRole("button", { name: "The Long Journey Home (2025)", exact: true }).click();
    } else await page.keyboard.press("Escape");
    await expect(
      hero.getByRole("heading", { name: "The Long Journey Home", exact: true }),
    ).toBeVisible();
    await expect(hero.locator(".media-hero-backdrop")).toHaveCount(0);
    await fits(page);
    await openScreen(page, "Series");
    await page.getByRole("button", { name: "Northern Lights", exact: true }).click();
    await expect(hero.getByRole("button", { name: "Play next", exact: true })).toBeVisible();
    await fits(page);
    await openScreen(page, "Music");
    await page.getByRole("button", { name: "Open Quiet Hours", exact: true }).click();
    await expect(hero.getByRole("heading", { name: "Quiet Hours", exact: true })).toBeVisible();
    await fits(page);
    expect(errors).toEqual([]);
    expect(unhandled).toEqual([]);
  });
}

for (const theme of themes)
  test(`${theme.name} and top navigation keep the main views accessible`, async ({ page }) => {
    const unhandled = await designFixture(page);
    await page.goto("/");
    await openAppearance(page);
    await appearance(page).getByRole("button", { name: theme.name, exact: true }).click();
    await choose(page, "Navigation", "Top bar");
    const dialogAxe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(dialogAxe.violations).toEqual([]);
    await page.keyboard.press("Escape");
    for (const screen of ["Movies", "Requests", "Downloads", "Settings"]) {
      await openScreen(page, screen);
      await fits(page);
      const axe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(axe.violations, `${theme.name}: ${screen}`).toEqual([]);
    }
    expect(unhandled).toEqual([]);
  });

test("custom colors are checked live and damaged storage falls back to the default", async ({
  page,
}) => {
  await designFixture(page);
  await page.addInitScript((key) => localStorage.setItem(key, "not-json"), themeStorageKey);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await expect(dialog.getByRole("button", { name: "Ember", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await openAdvanced(page);
  const colors = dialog.locator(".theme-colors");
  await colors.getByLabel("Theme name", { exact: true }).fill("My design");
  await colors
    .getByRole("textbox", { name: "Text", exact: true })
    .fill(defaultTheme.colors.background);
  await expect(dialog.getByRole("alert")).toContainText("4.5:1");
  await expect(colors.getByRole("button", { name: "Apply colors", exact: true })).toBeDisabled();
  await colors.getByRole("textbox", { name: "Text", exact: true }).fill(defaultTheme.colors.text);
  await colors.getByRole("button", { name: "Apply colors", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  const cached = await page.evaluate((key) => localStorage.getItem(key), themeStorageKey);
  expect(parseTheme(cached!).name).toBe("My design");
});

test("layout changes preserve custom color drafts and preset selection includes color scheme", async ({
  page,
}) => {
  await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await openAdvanced(page);
  const colors = dialog.locator(".theme-colors");
  await colors.getByLabel("Theme name", { exact: true }).fill("Cinema");
  await colors.getByRole("textbox", { name: "Accent", exact: true }).fill("#ffffff");
  await choose(page, "Spacing", "Compact");
  await choose(page, "Navigation", "Top bar");
  await expect(colors.getByLabel("Theme name", { exact: true })).toHaveValue("Cinema");
  await expect(colors.getByRole("textbox", { name: "Accent", exact: true })).toHaveValue("#ffffff");
  await colors.getByRole("button", { name: "Apply colors", exact: true }).click();
  const cached = await page.evaluate((key) => localStorage.getItem(key), themeStorageKey);
  expect(parseTheme(cached!)).toMatchObject({
    name: "Cinema",
    colors: { accent: "#ffffff" },
    layout: { spacing: 80, navigation: "top" },
  });
  await dialog.getByRole("button", { name: "Ember", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Ember", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await colors.getByRole("combobox", { name: "Color scheme", exact: true }).selectOption("light");
  await colors.getByRole("button", { name: "Apply colors", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Ember", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
});

test("custom midtone accents keep filled button text readable", async ({ page }) => {
  await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  await appearance(page)
    .getByLabel("Import theme", { exact: true })
    .setInputFiles({
      name: "midtone.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        serializeTheme({
          ...defaultTheme,
          colors: {
            ...defaultTheme.colors,
            background: "#000000",
            surface: "#000000",
            raised: "#000000",
            accent: "#777777",
          },
        }),
      ),
    });
  await page.keyboard.press("Escape");
  await openScreen(page, "Movies");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(result.violations).toEqual([]);
});
