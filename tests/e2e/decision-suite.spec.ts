import { test, expect, openScreen } from "./fixtures";
import type { Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

async function fitsViewport(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}

test("decision profiles can be tuned, tested live, saved and assigned to a library", async ({
  page,
}, testInfo) => {
  await signIn(page);
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Decisions", exact: true }).click();
  const panel = page.getByRole("region", { name: "Decision profiles", exact: true });
  await expect(panel.getByRole("button", { name: /^Balanced/ })).toHaveAttribute(
    "aria-current",
    "true",
  );
  await expect(panel.getByRole("button", { name: /^Best quality/ })).toBeVisible();
  await expect(panel.getByRole("button", { name: /^4K HDR/ })).toBeVisible();

  const name = `Tuned ${Date.now()}`;
  await panel.getByRole("button", { name: "Duplicate", exact: true }).click();
  await panel.getByLabel("Name", { exact: true }).fill(name);

  const tester = panel.getByRole("region", { name: "Test this profile", exact: true });
  await tester.getByRole("combobox", { name: "Type", exact: true }).selectOption("movie");
  await tester
    .getByRole("textbox", { name: "Release names", exact: true })
    .fill(
      [
        "Movie.2020.1080p.WEB-DL.DDP5.1.H.265-GOOD | 4",
        "Movie.2020.1080p.WEB-DL.DDP5.1.H.264-PLAIN | 4",
        "Movie.2020.1080p.BluRay.x265-BADGROUP | 4",
      ].join("\n"),
    );
  const results = tester.locator(".decision-results > li");
  await expect(results).toHaveCount(3);

  const sections = panel.getByRole("group", { name: "Profile sections", exact: true });
  await sections.getByRole("button", { name: "Preferences", exact: true }).click();
  await panel.getByRole("button", { name: "Video codec", exact: true }).click();
  await panel
    .getByRole("radiogroup", { name: "H.264", exact: true })
    .getByRole("radio", { name: "Block", exact: true })
    .check();
  await expect(results.filter({ hasText: "PLAIN" })).toContainText("Blocked codec");

  await sections.getByRole("button", { name: "Rules", exact: true }).click();
  await panel.getByRole("button", { name: "Add rule", exact: true }).click();
  await panel.getByLabel("Rule name", { exact: true }).fill("No bad group");
  await panel.getByRole("combobox", { name: "Field", exact: true }).selectOption("group");
  await panel.getByRole("combobox", { name: "Comparison", exact: true }).selectOption("is");
  await panel.getByRole("textbox", { name: "Value", exact: true }).fill("BADGROUP");
  await panel.getByRole("combobox", { name: "Then", exact: true }).selectOption("reject");
  await expect(results.filter({ hasText: "BADGROUP" })).toContainText(
    "Rejected by rule: No bad group",
  );
  await expect(results.first()).toContainText("GOOD");
  await page.screenshot({ path: testInfo.outputPath("decisions-desktop.png"), fullPage: true });

  await panel.getByRole("button", { name: "Create profile", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  const created = panel.getByRole("button", { name: new RegExp(`^${name}`) });
  await expect(created).toHaveAttribute("aria-current", "true");

  const saved = await (await page.request.get("/api/v1/decision-profiles")).json();
  const profile = saved.find((entry: { name: string }) => entry.name === name);
  expect(profile.policy.preferences.codec).toEqual({ avc: "block" });
  expect(profile.policy.rules[0].action).toEqual({ type: "reject" });

  await page.setViewportSize({ width: 390, height: 844 });
  await fitsViewport(page);
  await page.screenshot({ path: testInfo.outputPath("decisions-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 800 });

  await page.getByRole("tab", { name: "Libraries", exact: true }).click();
  await expect(
    page.getByRole("tabpanel", { name: "Libraries", exact: true }).getByRole("heading", {
      name: "Libraries",
    }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Decisions", exact: true }).click();
  await created.click();
  await panel.getByRole("button", { name: "Delete profile", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete profile" }).click();
  await expect(created).toHaveCount(0);
});

test("naming templates preview live, explain mistakes and fall back to the default", async ({
  page,
}, testInfo) => {
  await signIn(page);
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Naming", exact: true }).click();
  const panel = page.getByRole("region", { name: "Folder and file names", exact: true });
  const preview = panel.getByRole("list", { name: "Preview", exact: true });
  await expect(preview).toContainText(
    "Alien (1979) [tmdbid=348] [imdbid=tt0078748] - Bluray-2160p - Extended HDR - x265 TrueHD Atmos-GRP.mkv",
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
