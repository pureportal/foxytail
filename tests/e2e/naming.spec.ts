import { test, expect, openScreen, openSettingsPage, showAdvancedSettings } from "./fixtures";
import type { Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

async function fitsViewport(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}

test("naming templates preview live, explain mistakes and fall back to the default", async ({
  page,
}, testInfo) => {
  await signIn(page);
  await openScreen(page, "Settings");
  await showAdvancedSettings(page);
  await openSettingsPage(page, "Naming");
  const panel = page.getByRole("region", { name: "Folder and file names", exact: true });
  const preview = panel.getByRole("list", { name: "Preview", exact: true });
  await expect(preview).toContainText(
    "Alien (1979) [tmdbid=348] [imdbid=tt0078748] - Bluray-4K - Extended HDR - x265 TrueHD Atmos-GRP.mkv",
  );
  await expect(panel.getByRole("button", { name: "Save names", exact: true })).toBeDisabled();
  await expect(
    panel.getByRole("button", { name: "Use Foxytail default", exact: true }),
  ).toBeDisabled();

  await panel
    .getByRole("group", { name: "Library type" })
    .getByRole("button", { name: "Series" })
    .click();
  await expect(preview).toContainText("Chernobyl (2019) - S01E02-E03");
  const file = panel.getByLabel("File", { exact: true });
  await file.fill("{title} {nope}");
  await expect(panel.getByRole("alert")).toHaveText("{nope} is not available here.");
  await expect(panel.getByRole("button", { name: "Save names", exact: true })).toBeDisabled();
  await file.fill("{title}");
  await expect(panel.getByRole("alert")).toContainText("{episodes}");
  await file.fill("Season {season:00}/{title} S{season:00}E{episode:00}");
  await expect(panel.getByRole("alert")).toHaveCount(0);
  await expect(preview).toContainText("Chernobyl S01E01.mkv");
  await panel
    .getByRole("group", { name: "Insert token" })
    .getByRole("button", { name: "{group}" })
    .click();
  await expect(file).toHaveValue(/\{group\}/);
  await page.screenshot({ path: testInfo.outputPath("naming.png"), fullPage: true });
  await panel.getByRole("button", { name: "Save names", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  let settings = await (await page.request.get("/api/v1/naming")).json();
  expect(
    settings.schemes.find((scheme: { kind: string }) => scheme.kind === "series").customized,
  ).toBe(true);
  await panel.getByRole("button", { name: "Use Foxytail default", exact: true }).click();
  await panel.getByRole("button", { name: "Save names", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  settings = await (await page.request.get("/api/v1/naming")).json();
  expect(
    settings.schemes.find((scheme: { kind: string }) => scheme.kind === "series").customized,
  ).toBe(false);
  await page.setViewportSize({ width: 390, height: 844 });
  await fitsViewport(page);
});
