import {
  test,
  expect,
  type Page,
  type BrowserContext,
  createCollection,
  openScreen,
  openSettingsPage,
  showAdvancedSettings,
} from "./fixtures";
import { removeTestLibraries } from "./support/library-cleanup";
import AxeBuilder from "@axe-core/playwright";
import type { Identity, Library } from "@foxytail/contracts";
import path from "node:path";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";

let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];
let seeded = false;
const seededLibraries = new Set<string>();

test.afterAll(async () => {
  await removeTestLibraries([...seededLibraries]);
});

async function signIn(page: Page) {
  if (cookies.length) await page.context().addCookies(cookies);
  await page.goto("/");
  if (!cookies.length) {
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    cookies = await page.context().cookies();
  }
  if (!seeded) {
    const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
    const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
    for (const [name, kind, folder] of [
      ["Movies", "movie", "movies"],
      ["Music", "music", "music"],
      ["Series", "series", "series"],
    ]) {
      const existing = libraries.find((library) => library.name === name);
      if (existing) {
        seededLibraries.add(existing.id);
        continue;
      }
      const response = await page.request.post("/api/v1/libraries", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: {
          name,
          folders: [{ kind, path: path.resolve("data", process.env.MEDIA_DB_SCHEMA!, folder!) }],
        },
      });
      expect(response.ok()).toBeTruthy();
      seededLibraries.add(((await response.json()) as Library).id);
    }
    await expect
      .poll(
        async () => {
          const response = await page.request.get("/api/v1/items");
          expect(response.ok()).toBeTruthy();
          return (await response.json()).items.filter(
            (item: { title: string }) => item.title === "Synthetic Movie",
          ).length;
        },
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    seeded = true;
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
  }
  await expect(page.getByRole("heading", { name: "Synthetic Movie", exact: true })).toBeVisible();
}

async function navigate(page: Page, name: string) {
  await openScreen(page, name);
  await expect(page.getByRole("heading", { name, exact: true }).first()).toBeVisible();
}

async function accessible(page: Page) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    result.violations.map((violation) => ({
      id: violation.id,
      impact: violation.impact,
      nodes: violation.nodes.map((node) => node.target),
    })),
  ).toEqual([]);
}

test.describe.serial("Modernized interface", () => {
  for (const width of [1440, 768, 390, 320]) {
    test(`navigation and layouts at ${width}px`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 1000 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const errors: string[] = [];
      const failed: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("response", (response) => {
        if (response.url().includes("/api/v1/") && response.status() >= 500)
          failed.push(`${response.status()} ${new URL(response.url()).pathname}`);
      });
      await signIn(page);
      for (const screen of [
        "Library",
        "Movies",
        "Series",
        "Music",
        "Collections",
        "Requests",
        "Downloads",
        "Settings",
      ]) {
        await navigate(page, screen);
        await expect
          .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
          .toBeTruthy();
        if (screen === "Settings") {
          await openSettingsPage(page, "Account");
          await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-busy", "false");
          if ([1440, 390].includes(width))
            await expect(page).toHaveScreenshot(`settings-${width}.png`, {
              animations: "disabled",
            });
          for (const name of [
            "Libraries",
            "Metadata",
            "Downloaders",
            "Indexers",
            "Requests",
            "Users",
            "Devices",
            "Server",
            "About",
          ]) {
            await openSettingsPage(page, name);
            await expect
              .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
              .toBeTruthy();
          }
        }
        await page.screenshot({
          path: testInfo.outputPath(`${screen.toLowerCase()}-${width}.png`),
          fullPage: true,
        });
      }
      expect(errors).toEqual([]);
      expect(failed).toEqual([]);
    });
  }

  test("main screens meet automated accessibility checks", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    for (const screen of [
      "Library",
      "Movies",
      "Series",
      "Music",
      "Collections",
      "Requests",
      "Downloads",
    ]) {
      await navigate(page, screen);
      await accessible(page);
    }
  });

  test("settings sections meet automated accessibility checks", async ({ page }) => {
    await signIn(page);
    await page.setViewportSize({ width: 1440, height: 1000 });
    await navigate(page, "Settings");
    await expect(page.getByRole("tabpanel")).toHaveAttribute("aria-busy", "false");
    for (const name of [
      "Account",
      "Libraries",
      "Storage",
      "Metadata",
      "Downloaders",
      "Indexers",
      "Requests",
      "Users",
      "Devices",
      "Server",
      "About",
    ]) {
      await openSettingsPage(page, name);
      await accessible(page);
    }
  });

  test("settings preserve drafts, validate input, save accounts and protect unsaved changes", async ({
    page,
  }) => {
    await signIn(page);
    await navigate(page, "Settings");
    const tab = page.getByRole("tab", { name: "Account", exact: true });
    await tab.focus();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByRole("tab", { name: "Appearance", exact: true })).toBeFocused();
    await page.keyboard.press("Home");
    await expect(tab).toBeFocused();
    await openSettingsPage(page, "Users");
    const disclosure = page.getByRole("button", { name: "Create account", exact: true });
    await disclosure.click();
    const form = page.getByRole("form", { name: "Create account", exact: true });
    await form.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(form.getByLabel("Username", { exact: true })).toBeFocused();
    await form.getByLabel("Username", { exact: true }).fill("ui-account");
    await form.getByLabel("Name", { exact: true }).fill("UI account");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Keep editing", exact: true }).click();
    await expect(form.getByLabel("Name", { exact: true })).toHaveValue("UI account");
    await form.getByLabel("Password", { exact: true }).fill("UI account password 2026");
    await form.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(form).toHaveCount(0);
    const accounts = await (await page.request.get("/api/v1/accounts")).json();
    expect(
      accounts.some((account: { name: string }) => account.name === "UI account"),
    ).toBeTruthy();
    const movies = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "UI account", exact: true }) })
      .getByRole("checkbox", { name: "Movies", exact: true });
    await expect(movies).toBeChecked();
    await movies.uncheck();
    await expect(movies).toBeEnabled();
    await expect(movies).not.toBeChecked();
    await disclosure.click();
    await form.getByLabel("Name", { exact: true }).fill("Unfinished account");
    await page.keyboard.press("Escape");
    await page.getByRole("button", { name: "Discard changes", exact: true }).click();
    await expect(form).toHaveCount(0);
    await openScreen(page, "Requests");
    await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();
  });

  test("scan schedules validate, save, contain focus and restore the trigger", async ({
    page,
  }, testInfo) => {
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await navigate(page, "Settings");
    await showAdvancedSettings(page);
    await openSettingsPage(page, "Libraries");
    const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
    const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
    const movies = libraries.find((library) => library.name === "Movies")!;
    const route = `/api/v1/libraries/${movies.id}/scan-schedule`;
    const schedule = await (await page.request.get(route)).json();
    if (schedule.interval_seconds !== null) {
      const reset = await page.request.put(route, {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { revision: schedule.revision, interval_seconds: null },
      });
      expect(reset.ok()).toBeTruthy();
    }
    const trigger = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "Movies", exact: true }) })
      .getByRole("button", { name: "Scan schedule", exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Scan schedule", exact: true });
    await expect(
      dialog.getByRole("button", { name: "Save scan schedule", exact: true }),
    ).toBeEnabled();
    await expect(dialog).toHaveScreenshot("scan-schedule-390.png", { animations: "disabled" });
    await accessible(page);
    for (let index = 0; index < 6; index++) {
      await page.keyboard.press("Tab");
      expect(
        await dialog.evaluate((element) => element.contains(document.activeElement)),
      ).toBeTruthy();
    }
    await dialog.getByLabel("Automatic scans").check();
    await dialog.getByLabel("Interval (minutes)").fill("4");
    await dialog.getByRole("button", { name: "Save scan schedule", exact: true }).click();
    await expect(dialog.getByLabel("Interval (minutes)")).toBeFocused();
    await dialog.getByLabel("Interval (minutes)").fill("15");
    await dialog.getByRole("button", { name: "Save scan schedule", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Scan schedule saved.");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog.getByLabel("Interval (minutes)")).toHaveValue("15");
    await dialog.getByLabel("Interval (minutes)").fill("30");
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(trigger).toBeFocused();
    await page.screenshot({ path: testInfo.outputPath("libraries-mobile.png"), fullPage: true });
  });

  test("unsaved dialog edits survive canceled reloads and return focus when editing resumes", async ({
    page,
  }, testInfo) => {
    await signIn(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await navigate(page, "Settings");
    await showAdvancedSettings(page);
    await openSettingsPage(page, "Libraries");
    const trigger = page.getByRole("button", { name: "Scan schedule", exact: true }).first();
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Scan schedule", exact: true });
    await expect(dialog.getByLabel("Automatic scans")).toBeEnabled();
    const enabled = await dialog.getByLabel("Automatic scans").isChecked();
    await dialog.getByLabel("Automatic scans").check();
    const interval = dialog.getByLabel("Interval (minutes)");
    const original = await interval.inputValue();
    const draft = original === "30" ? "45" : "30";
    await interval.fill(draft);
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(interval).toBeFocused();
    await expect(interval).toHaveValue(draft);
    await page.keyboard.press("Escape");
    await expect(dialog.getByRole("button", { name: "Keep editing" })).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(interval).toBeFocused();
    await Promise.all([
      page.waitForEvent("dialog", { timeout: 5000 }).then(async (prompt) => {
        expect(prompt.type()).toBe("beforeunload");
        await prompt.dismiss();
      }),
      page.evaluate(() => window.location.reload()),
    ]);
    await expect(interval).toHaveValue(draft);
    await page.screenshot({
      path: testInfo.outputPath("unsaved-schedule-mobile.png"),
    });
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Discard changes" }).click();
    await expect(trigger).toBeFocused();
    await trigger.click();
    await expect(dialog.getByLabel("Automatic scans")).toBeChecked({ checked: enabled });
    if (enabled) await expect(interval).toHaveValue(original);
    await dialog.getByRole("button", { name: "Close scan schedule", exact: true }).click();
  });

  test("metadata editing, advanced options, search recovery and actual playback", async ({
    page,
  }, testInfo) => {
    await signIn(page);
    const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
    const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, `interface-${randomUUID()}`);
    await mkdir(root);
    await copyFile(
      path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "movies", "Synthetic Movie.mp4"),
      path.join(root, "Interface Movie.mp4"),
    );
    await writeFile(
      path.join(root, "Interface Movie.nfo"),
      "<movie><title>Interface Movie</title></movie>",
    );
    const created = await page.request.post("/api/v1/libraries", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { name: "Interface review", folders: [{ kind: "movie", path: root }] },
    });
    expect(created.ok()).toBeTruthy();
    const library = await created.json();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/items?library_id=${library.id}`)).json()).items
            .length,
        { timeout: 20000 },
      )
      .toBe(1);
    const item = (await (await page.request.get(`/api/v1/items?library_id=${library.id}`)).json())
      .items[0];
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.setViewportSize({ width: 390, height: 844 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.getByRole("button", { name: "Filters", exact: true }).click();
    await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(library.id);
    await page.getByLabel("Search", { exact: true }).fill("Interface Movie");
    const card = page.locator(`[data-item-id="${item.id}"]`);
    await expect(page.locator(".catalog-card")).toHaveCount(1);
    await card.locator(".catalog-card-art").hover();
    await card.getByRole("button", { name: "Edit metadata", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit metadata", exact: true });
    await expect(dialog.getByLabel("Title", { exact: true })).toHaveValue("Interface Movie");
    const advanced = dialog.getByRole("button", { name: "Advanced options", exact: true });
    await advanced.click();
    await expect(
      dialog.getByRole("button", { name: "Hide advanced options", exact: true }),
    ).toHaveAttribute("aria-expanded", "true");
    await expect(dialog.getByLabel("Lock title", { exact: true })).toBeVisible();
    await expect(dialog).toHaveScreenshot("metadata-advanced-390.png", { animations: "disabled" });
    await accessible(page);
    await dialog.getByRole("button", { name: "Hide advanced options", exact: true }).click();
    await expect(dialog.getByLabel("Lock title", { exact: true })).toBeHidden();
    await dialog.getByLabel("Title", { exact: true }).fill("");
    await dialog.getByRole("button", { name: "Save metadata", exact: true }).click();
    await expect(dialog.getByLabel("Title", { exact: true })).toBeFocused();
    await dialog.getByLabel("Title", { exact: true }).fill("Interface Movie");
    await dialog.getByRole("button", { name: "Save metadata", exact: true }).click();
    await expect(dialog.getByRole("status")).toHaveText("Metadata saved.");
    await page.keyboard.press("Escape");
    await expect(card.getByRole("button", { name: "Edit metadata", exact: true })).toBeFocused();
    await card.getByRole("button", { name: "Play", exact: true }).click();
    const player = page.getByRole("main", { name: "Video player" });
    await expect
      .poll(
        () => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 15000 },
      )
      .toBeGreaterThan(0.1);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    await expect(card.getByRole("button", { name: /^(Play|Resume)$/ })).toBeFocused();
    await page.getByLabel("Search", { exact: true }).fill("no-result-ui-test");
    await expect(
      page.getByRole("heading", { name: "No matching items", exact: true }),
    ).toBeVisible();
    await page.locator(".empty-state").getByRole("button", { name: "Clear filters" }).click();
    await expect(card).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("library-mobile.png"), fullPage: true });
  });

  test("collections create, rename and delete with a deliberate confirmation", async ({ page }) => {
    await signIn(page);
    await navigate(page, "Collections");
    const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
    await createCollection(
      page,
      "Weekend",
      libraries.find((library) => library.name === "Movies")!.id,
    );
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("button", { name: "Rename collection", exact: true }).click();
    const rename = page.getByRole("form", { name: "Rename collection", exact: true });
    await expect(rename.getByLabel("Name", { exact: true })).toHaveValue("Weekend");
    await rename.getByLabel("Name", { exact: true }).fill("Weekend movies");
    await rename.getByRole("button", { name: "Save changes", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Weekend movies", exact: true })).toBeVisible();
    const remove = page.getByRole("button", { name: "Delete collection", exact: true });
    await remove.click();
    const dialog = page.getByRole("dialog", { name: "Delete collection", exact: true });
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await accessible(page);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(remove).toBeFocused();
    await remove.click();
    await dialog.getByRole("button", { name: "Delete collection", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Collections", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Weekend movies/ })).toHaveCount(0);
  });
});
