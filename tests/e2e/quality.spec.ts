import { test, expect, openScreen, openSettingsPage } from "./fixtures";
import type { Page } from "@playwright/test";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

test("quality settings choose versions per category and rank release features", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 1280, height: 2200 });
  await signIn(page);
  await openScreen(page, "Settings");
  await openSettingsPage(page, "Quality");
  const panel = page.getByRole("form", { name: "Quality", exact: true });
  const features = panel.locator(".quality-feature");
  await expect(features.first()).toContainText("Original audio");

  await panel
    .getByRole("combobox", { name: "Series wanted quality", exact: true })
    .selectOption("720");
  await panel
    .getByRole("combobox", { name: "Series lowest quality", exact: true })
    .selectOption("480");
  await panel
    .getByRole("combobox", { name: "Movies wanted quality", exact: true })
    .selectOption("2160");
  await expect(
    panel.getByRole("combobox", { name: "Movies lowest quality", exact: true }),
  ).toHaveValue("720");

  await panel
    .getByRole("radiogroup", { name: "AV1", exact: true })
    .getByRole("radio", { name: "Yes", exact: true })
    .check();
  const hdrHandle = panel.getByRole("button", { name: /^Move HDR,/ });
  await hdrHandle.focus();
  await page.keyboard.press("ArrowUp");
  await expect(features.first()).toContainText("HDR");
  await expect(hdrHandle).toBeFocused();

  const av1 = features.filter({ hasText: "AV1" });
  const handle = av1.getByRole("button", { name: /^Move AV1,/ });
  const from = await handle.boundingBox();
  const to = await features.nth(1).boundingBox();
  await page.mouse.move(from!.x + from!.width / 2, from!.y + from!.height / 2);
  await page.mouse.down();
  await page.mouse.move(from!.x + from!.width / 2, to!.y + 4, { steps: 20 });
  await page.mouse.up();
  const order = async () =>
    (await features.locator("strong").allTextContents()).map((label) => label.trim());
  await expect.poll(async () => (await order()).indexOf("AV1")).toBeLessThan(2);
  const ranked = await order();
  await page.screenshot({ path: testInfo.outputPath("quality.png"), fullPage: true });

  await panel
    .getByRole("radiogroup", { name: "Upgrade movies and series", exact: true })
    .getByRole("radio", { name: "Yes", exact: true })
    .check();
  await panel.getByRole("button", { name: "Save", exact: true }).click();
  await expect(panel.getByRole("status")).toHaveText("Saved");
  const saved = await (await page.request.get("/api/v1/wanted")).json();
  expect(saved.settings.versions.series).toEqual({
    wanted: 720,
    fallback: 480,
    fallback_after_hours: 24,
  });
  expect(saved.settings.versions.movies.wanted).toBe(2160);
  expect(saved.settings.upgrades).toBe(true);
  const savedFeatures = saved.settings.preferences.features as {
    feature: string;
    wanted: boolean;
  }[];
  expect(
    savedFeatures
      .slice(0, 2)
      .map((choice) => choice.feature)
      .sort(),
  ).toEqual(["av1", "hdr"]);
  expect(savedFeatures.find((choice) => choice.feature === "av1")?.wanted).toBe(true);

  await page.reload();
  await expect.poll(order).toEqual(ranked);
  await expect(
    page
      .getByRole("radiogroup", { name: "Upgrade movies and series", exact: true })
      .getByRole("radio", { name: "Yes", exact: true }),
  ).toBeChecked();
  await expect(
    page.getByRole("combobox", { name: "Series wanted quality", exact: true }),
  ).toHaveValue("720");
});
