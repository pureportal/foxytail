import { test, expect, type Page, openScreen } from "./fixtures";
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
async function fits(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}
async function navigate(page: Page, name: string) {
  await openScreen(page, name);
}

test("appearance persists, exports and imports across clients without losing keyboard focus", async ({
  page,
}, testInfo) => {
  const unhandled = await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await dialog.getByRole("button", { name: "Midnight", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Navigation", exact: true }).selectOption("top");
  await dialog.getByRole("combobox", { name: "Density", exact: true }).selectOption("compact");
  await dialog.getByRole("combobox", { name: "Poster size", exact: true }).selectOption("large");
  await dialog.getByRole("combobox", { name: "Corners", exact: true }).selectOption("square");
  await dialog.getByLabel("Show backdrops", { exact: true }).uncheck();
  await dialog.getByLabel("Reduce motion", { exact: true }).check();
  const downloadEvent = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export theme", exact: true }).click();
  const download = await downloadEvent;
  const file = testInfo.outputPath("theme.json");
  await download.saveAs(file);
  const exported = parseTheme(await readFile(file, "utf8"));
  expect(exported.layout).toEqual({
    navigation: "top",
    density: "compact",
    posters: "large",
    corners: "square",
    backdrops: false,
    motion: "reduced",
  });
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Appearance", exact: true })).toBeFocused();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-navigation", "top");
  await openAppearance(page);
  await expect(dialog.getByRole("button", { name: "Midnight", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByRole("button", { name: "Reset appearance", exact: true }).click();
  await dialog.getByLabel("Import theme", { exact: true }).setInputFiles(file);
  await expect(dialog.getByRole("combobox", { name: "Poster size", exact: true })).toHaveValue(
    "large",
  );
  await dialog.getByLabel("Import theme", { exact: true }).setInputFiles({
    name: "invalid.json",
    mimeType: "application/json",
    buffer: Buffer.from('{"version":1}'),
  });
  await expect(dialog.getByRole("alert")).toContainText("Invalid theme");
  const saved = await page.evaluate((key) => localStorage.getItem(key), themeStorageKey);
  expect(parseTheme(saved!)).toEqual(exported);
  await dialog.getByRole("button", { name: "Reset appearance", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await navigate(page, "Settings");
  await page.getByRole("tab", { name: "Appearance", exact: true }).click();
  await expect(
    page.getByRole("tabpanel").getByRole("button", { name: "Ember", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  expect(unhandled).toEqual([]);
});

test("desktop theme export handles cancellation and save errors without changing appearance", async ({
  page,
}) => {
  await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await dialog.getByRole("button", { name: "Midnight", exact: true }).click();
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
    await navigate(page, "Movies");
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
    await page.screenshot({
      path: testInfo.outputPath(`movie-detail-${width}.png`),
      fullPage: true,
    });
    await openAppearance(page);
    await appearance(page).getByRole("button", { name: "Daylight", exact: true }).click();
    await fits(page);
    await page.screenshot({ path: testInfo.outputPath(`appearance-light-${width}.png`) });
    const axe = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(axe.violations).toEqual([]);
    await appearance(page).getByLabel("Show backdrops", { exact: true }).uncheck();
    await page.keyboard.press("Escape");
    await expect(hero.locator(".media-hero-backdrop")).toHaveCount(0);
    await fits(page);
    await navigate(page, "Series");
    await page.getByRole("button", { name: "Northern Lights", exact: true }).click();
    await expect(hero.getByRole("button", { name: "Play next", exact: true })).toBeVisible();
    await fits(page);
    await navigate(page, "Music");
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
    {
      await openAppearance(page);
      await appearance(page).getByRole("button", { name: theme.name, exact: true }).click();
      await appearance(page)
        .getByRole("combobox", { name: "Navigation", exact: true })
        .selectOption("top");
      const dialogAxe = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(dialogAxe.violations).toEqual([]);
      await page.keyboard.press("Escape");
      for (const screen of ["Movies", "Requests", "Downloads", "Settings"]) {
        await navigate(page, screen);
        await fits(page);
        const axe = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
          .analyze();
        expect(axe.violations, `${theme.name}: ${screen}`).toEqual([]);
      }
    }
    expect(unhandled).toEqual([]);
  });

test("custom color validation preserves a readable theme and recovers from damaged storage", async ({
  page,
}) => {
  await designFixture(page);
  await page.addInitScript((key) => localStorage.setItem(key, "not-json"), themeStorageKey);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await expect(dialog.getByRole("alert")).toContainText("could not be restored");
  await dialog.getByRole("button", { name: "Reset appearance", exact: true }).click();
  await dialog.getByText("Custom colors", { exact: true }).click();
  await dialog.getByLabel("Theme name", { exact: true }).fill("My design");
  await dialog.getByLabel("Text", { exact: true }).fill(defaultTheme.colors.background);
  await dialog.getByRole("button", { name: "Apply colors", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("contrast");
  await dialog.getByLabel("Text", { exact: true }).fill(defaultTheme.colors.text);
  await dialog.getByRole("button", { name: "Apply colors", exact: true }).click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  const saved = await page.evaluate((key) => localStorage.getItem(key), themeStorageKey);
  expect(parseTheme(saved!).name).toBe("My design");
  expect(serializeTheme(parseTheme(saved!))).toContain("My design");
});

test("layout changes preserve custom color drafts and preset selection includes color scheme", async ({
  page,
}) => {
  await designFixture(page);
  await page.goto("/");
  await openAppearance(page);
  const dialog = appearance(page);
  await dialog.getByText("Custom colors", { exact: true }).click();
  await dialog.getByLabel("Theme name", { exact: true }).fill("Cinema");
  await dialog.getByLabel("Accent", { exact: true }).fill("#ffffff");
  await dialog.getByRole("combobox", { name: "Density", exact: true }).selectOption("compact");
  await dialog.getByRole("combobox", { name: "Navigation", exact: true }).selectOption("top");
  await expect(dialog.getByLabel("Theme name", { exact: true })).toHaveValue("Cinema");
  await expect(dialog.getByLabel("Accent", { exact: true })).toHaveValue("#ffffff");
  await dialog.getByRole("button", { name: "Apply colors", exact: true }).click();
  const saved = await page.evaluate((key) => localStorage.getItem(key), themeStorageKey);
  expect(parseTheme(saved!)).toMatchObject({
    name: "Cinema",
    colors: { accent: "#ffffff" },
    layout: { density: "compact", navigation: "top" },
  });
  await dialog.getByRole("button", { name: "Ember", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Ember", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await dialog.getByText("Custom colors", { exact: true }).click();
  await dialog.getByRole("combobox", { name: "Color scheme", exact: true }).selectOption("light");
  await dialog.getByRole("button", { name: "Apply colors", exact: true }).click();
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
  await navigate(page, "Movies");
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(result.violations).toEqual([]);
});
