import { test, expect, openScreen, openSettingsPage } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { request } from "@playwright/test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

test.describe.serial("Live TMDB catalog", () => {
  test.skip(
    !process.env.TMDB_CATALOG_TEST,
    "Requires a configured, enabled TMDB integration and explicit live-provider testing.",
  );
  test.use({ storageState: process.env.CATALOG_AUTH_STATE });
  test.beforeAll(async ({ baseURL }, testInfo) => {
    test.setTimeout(1200000);
    if (!process.env.CATALOG_AUTH_STATE)
      throw new Error("Set CATALOG_AUTH_STATE to a local administrator session.");
    const client = await request.newContext({
      baseURL,
      storageState: process.env.CATALOG_AUTH_STATE,
    });
    try {
      const response = await client.get("/api/v1/libraries?limit=100");
      if (!response.ok()) throw new Error(`Catalog session unavailable (${response.status()}).`);
      const libraries = (await response.json()).items;
      const populated = await Promise.all(
        [
          ["TMDB movies", "/api/v1/movies", 52],
          ["TMDB series", "/api/v1/series", 12],
        ].map(async ([name, route, count]) => {
          const library = libraries.find((entry: { name: string }) => entry.name === name);
          if (!library) return false;
          const response = await client.get(`${route}?libraryId=${library.id}&limit=200`);
          if (!response.ok()) throw new Error(`Catalog unavailable (${response.status()}).`);
          const page = await response.json();
          return (
            page.items.length === count &&
            page.items.every((item: { artwork?: { fingerprint: string } }) =>
              Boolean(item.artwork?.fingerprint),
            )
          );
        }),
      );
      if (populated.every(Boolean)) {
        await testInfo.attach("seed-result", {
          body: JSON.stringify({ reused: true, titles: 64 }),
          contentType: "application/json",
        });
        return;
      }
    } finally {
      await client.dispose();
    }
    const { stdout } = await promisify(execFile)(process.execPath, ["scripts/seed-demo.mjs"], {
      env: {
        ...process.env,
        DEMO_SERVER: baseURL,
        DEMO_STORAGE_STATE: process.env.CATALOG_AUTH_STATE,
        DEMO_ROOT: process.env.DEMO_ROOT ?? path.resolve("data/tmdb-catalog"),
      },
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    await testInfo.attach("seed-result", { body: stdout, contentType: "application/json" });
  });

  test("bundled TMDB supports title search without credential setup", async ({ page }) => {
    await page.goto("/");
    const providers = (await (await page.request.get("/api/v1/title-providers")).json()).items;
    const tmdb = providers.find(
      (entry: { id: string }) => entry.id === "18d277f9-f095-4ca3-a92e-deca44446e19",
    );
    expect(tmdb).toMatchObject({ provider: "tmdb", name: "TMDB", kinds: ["movie", "series"] });
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Metadata");
    const tmdbCard = page
      .getByRole("listitem")
      .filter({ has: page.getByRole("heading", { name: "TMDB", exact: true }) });
    await expect(tmdbCard.getByRole("switch", { name: "Enabled", exact: true })).toBeChecked();
    await expect(tmdbCard.getByRole("button", { name: "Edit", exact: true })).toHaveCount(0);
    await expect(tmdbCard.getByRole("button", { name: "Remove TMDB", exact: true })).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("button", { name: "Movies", exact: true })
      .click();
    await page.getByRole("button", { name: "Add title", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Add title", exact: true });
    await dialog
      .getByRole("searchbox", { name: "Search titles", exact: true })
      .fill("Interstellar");
    await dialog.getByRole("button", { name: "Search titles", exact: true }).click();
    await expect(dialog.getByRole("heading", { name: /Interstellar/ }).first()).toBeVisible({
      timeout: 30000,
    });
    await expect(
      dialog.getByRole("button", { name: "Add Interstellar", exact: true }).first(),
    ).toBeEnabled();
  });

  test("64 real titles have TMDB artwork and no playable files", async ({ page }) => {
    await page.goto("/");
    const libraries = (await (await page.request.get("/api/v1/libraries?limit=100")).json()).items;
    for (const [name, route, count] of [
      ["TMDB movies", "/api/v1/movies", 52],
      ["TMDB series", "/api/v1/series", 12],
    ] as const) {
      const library = libraries.find((entry: { name: string }) => entry.name === name);
      expect(library).toBeTruthy();
      const result = await (
        await page.request.get(`${route}?libraryId=${library.id}&limit=200`)
      ).json();
      expect(result.items).toHaveLength(count);
      for (const entry of result.items) {
        expect(entry.artwork?.fingerprint).toMatch(/^[a-f0-9]{64}$/);
        expect(entry.availableCount).toBe(0);
        expect(Object.keys(entry.externalIds)).toContain(
          route.includes("movies") ? "tmdb:movie" : "tmdb:tv",
        );
      }
    }
  });

  for (const width of [1440, 768, 390, 320]) {
    test(`real poster browsing and title details at ${width}px`, async ({ page }, testInfo) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.setViewportSize({ width, height: 960 });
      await page.goto("/");
      const navigation = page.getByRole("navigation", { name: "Main", exact: true });
      for (const screen of ["Movies", "Series"]) {
        await navigation.getByRole("button", { name: screen, exact: true }).click();
        const region = page.getByRole("region", {
          name: screen === "Movies" ? "Movie library" : "Series library",
        });
        await expect(region).toHaveAttribute("aria-busy", "false");
        await expect(region.locator(".artwork img").first()).toBeVisible();
        await expect
          .poll(() =>
            region
              .locator(".artwork img")
              .first()
              .evaluate((image: HTMLImageElement) => image.naturalWidth),
          )
          .toBeGreaterThan(0);
        expect(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        ).toBeTruthy();
        expect(
          (
            await new AxeBuilder({ page })
              .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
              .analyze()
          ).violations,
        ).toEqual([]);
        await page.screenshot({
          path: testInfo.outputPath(`tmdb-${screen.toLowerCase()}-${width}.png`),
        });
      }
      await navigation.getByRole("button", { name: "Movies", exact: true }).click();
      await page.getByLabel("Search movies", { exact: true }).fill("Interstellar");
      await page.getByLabel("Search movies", { exact: true }).press("Enter");
      await page
        .getByRole("list", { name: "Movies", exact: true })
        .getByRole("button", { name: /Interstellar/ })
        .first()
        .click();
      await expect(page.getByRole("heading", { name: "Interstellar", exact: true })).toBeFocused();
      await expect(page.locator(".artwork-backdrop img")).toBeVisible();
      await expect(page.getByRole("button", { name: "Play movie", exact: true })).toBeDisabled();
      await expect(page.getByText("Not on disk", { exact: true })).toBeVisible();
      await page.screenshot({ path: testInfo.outputPath(`tmdb-detail-${width}.png`) });
      expect(errors).toEqual([]);
    });
  }
});
