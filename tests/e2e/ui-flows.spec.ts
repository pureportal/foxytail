import { test, expect, type Page, openScreen, openSettingsPage } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import { uiFlowFixture } from "./support/ui-flow-fixture";

async function navigate(page: Page, name: string) {
  await openScreen(page, name);
}

async function fits(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
  const dialog = page.getByRole("dialog");
  if (await dialog.count()) await expect(dialog.last()).toBeInViewport({ ratio: 1 });
}

for (const width of [1440, 390, 320]) {
  test(`collections browse, create, add, rename and reorder at ${width}px`, async ({
    page,
  }, testInfo) => {
    const { unhandled } = await uiFlowFixture(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await expect(
      page.locator(".app-header").getByRole("button", { name: /Change server|Sign out/ }),
    ).toHaveCount(0);
    await navigate(page, "Collections");
    await expect(page.getByRole("textbox")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Weekend films 2 items" })).toBeVisible();
    await fits(page);
    await page.screenshot({
      path: testInfo.outputPath(`collections-${width}.png`),
      fullPage: true,
    });
    await page.getByRole("button", { name: "Create collection", exact: true }).click();
    let dialog = page.getByRole("dialog", { name: "Create collection", exact: true });
    await expect(dialog.getByLabel("Name", { exact: true })).toBeFocused();
    await dialog.getByLabel("Name", { exact: true }).fill("Sunday evening");
    await dialog.getByRole("combobox", { name: "Library", exact: true }).selectOption("films");
    await fits(page);
    await page.screenshot({ path: testInfo.outputPath(`create-collection-${width}.png`) });
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Keep editing" }).click();
    await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Sunday evening");
    await dialog.getByRole("button", { name: "Create collection", exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Sunday evening" })).toBeVisible();
    await page.getByRole("button", { name: "Add items", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Add items", exact: true });
    await dialog.getByRole("button", { name: "Add Nightfall", exact: true }).click();
    await expect(dialog.getByRole("button", { name: "Nightfall added" })).toBeDisabled();
    await dialog.getByRole("button", { name: "Add Northern Lights", exact: true }).click();
    await expect(dialog.locator('[aria-busy="true"]')).toHaveCount(0);
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await page.getByRole("button", { name: "Move Northern Lights up" }).click();
    await expect(
      page.getByRole("list", { name: "Collection entries" }).getByRole("listitem").first(),
    ).toContainText("Northern Lights");
    await page.getByRole("button", { name: "Rename collection", exact: true }).click();
    dialog = page.getByRole("dialog", { name: "Rename collection" });
    await dialog.getByLabel("Name", { exact: true }).fill("Sunday favourites");
    await dialog.getByRole("button", { name: "Save changes" }).click();
    await expect(page.getByRole("heading", { name: "Sunday favourites" })).toBeVisible();
    await page.getByRole("button", { name: "Done", exact: true }).click();
    await expect(page.getByRole("button", { name: "Delete collection" })).toHaveCount(0);
    await fits(page);
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    expect(unhandled).toEqual([]);
  });

  test(`details show editing only on demand at ${width}px`, async ({ page }, testInfo) => {
    const { unhandled } = await uiFlowFixture(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    for (const [screen, title] of [
      ["Movies", "The Long Journey Home"],
      ["Series", "Northern Lights"],
    ]) {
      await navigate(page, screen!);
      await page
        .getByRole("button", { name: screen === "Movies" ? `${title} (2025)` : title, exact: true })
        .click();
      await expect(page.locator("details.artwork-editor")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Episode settings", exact: true })).toHaveCount(
        0,
      );
      await fits(page);
      await page.screenshot({
        path: testInfo.outputPath(`${screen!.toLowerCase()}-detail-${width}.png`),
        fullPage: true,
      });
      const edit = page.getByRole("button", { name: "Edit", exact: true });
      await edit.click();
      if (screen === "Movies")
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Artwork", exact: true })
          .click();
      await expect(
        page.getByRole("dialog").getByRole("combobox", { name: "Artwork source", exact: true }),
      ).toBeVisible();
      await fits(page);
      await page.keyboard.press("Escape");
      await expect(edit).toBeFocused();
    }
    await navigate(page, "Music");
    await page.getByRole("button", { name: "Open Quiet Hours" }).click();
    await expect(page.locator("details.artwork-editor")).toHaveCount(0);
    await page.getByRole("button", { name: "Edit", exact: true }).click();
    await expect(page.getByRole("dialog").getByLabel("Title", { exact: true })).toHaveValue(
      "Quiet Hours",
    );
    await fits(page);
    await page.keyboard.press("Escape");
    expect(unhandled).toEqual([]);
  });

  test(`settings and creation dialogs stay focused at ${width}px`, async ({ page }, testInfo) => {
    const { unhandled } = await uiFlowFixture(page);
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/");
    await navigate(page, "Settings");
    for (const [tab, action] of [
      ["Account", "Change PIN"],
      ["Users", "Create account"],
      ["Libraries", "Add library"],
      ["Indexers", "Add indexer"],
      ["Devices", "Pair device"],
    ]) {
      await openSettingsPage(page, tab!);
      const trigger = page.getByRole("button", { name: action, exact: true });
      await trigger.click();
      const dialog = page.getByRole("dialog", { name: action, exact: true });
      await expect(dialog).toBeVisible();
      await fits(page);
      await page.screenshot({
        path: testInfo.outputPath(`${action!.toLowerCase().replaceAll(" ", "-")}-${width}.png`),
      });
      const accessibility = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
        .analyze();
      expect(accessibility.violations).toEqual([]);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(trigger).toBeFocused();
    }
    for (const tab of ["Downloaders", "Metadata", "Requests", "Appearance", "About"]) {
      await openSettingsPage(page, tab);
      await fits(page);
    }
    await openSettingsPage(page, "Account");
    await page.getByRole("button", { name: "Change server", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
    await fits(page);
    await page.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(page.getByRole("tabpanel")).toBeVisible();
    expect(unhandled).toEqual([]);
  });
}

test("failed creation keeps the draft and presents the error inside the dialog", async ({
  page,
}) => {
  const fixture = await uiFlowFixture(page);
  await page.goto("/");
  await navigate(page, "Collections");
  await page.getByRole("button", { name: "Create collection", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Name", { exact: true }).fill("Keep this name");
  await dialog.getByRole("combobox", { name: "Library", exact: true }).selectOption("films");
  fixture.failNextCollection();
  await dialog.getByRole("button", { name: "Create collection", exact: true }).click();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(dialog.getByLabel("Name", { exact: true })).toHaveValue("Keep this name");
  await dialog.getByRole("button", { name: "Create collection", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Keep this name" })).toBeVisible();
  expect(fixture.unhandled).toEqual([]);
});

test("requests and playlists open creation only when requested", async ({ page }, testInfo) => {
  const { unhandled } = await uiFlowFixture(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await navigate(page, "Requests");
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Request a title", exact: true }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel("Title", { exact: true }).fill("Arrival");
  await fits(page);
  await page.screenshot({ path: testInfo.outputPath("request-390.png") });
  await dialog.getByRole("button", { name: "Request", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Arrival", exact: true })).toBeVisible();
  await navigate(page, "Music");
  await page
    .getByRole("navigation", { name: "Music views" })
    .getByRole("button", { name: "Playlists", exact: true })
    .click();
  await expect(page.getByLabel("Playlist name", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Create playlist", exact: true }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel("Playlist name", { exact: true }).fill("Late nights");
  await fits(page);
  await page.screenshot({ path: testInfo.outputPath("playlist-390.png") });
  await dialog.getByRole("button", { name: "Create playlist", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Late nights", exact: true })).toBeVisible();
  expect(unhandled).toEqual([]);
});
