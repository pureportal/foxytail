import { test, expect, type Page, openScreen } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";
import type { TelevisionEpisode } from "@foxytail/contracts";
import { designFixture } from "./support/design-fixture";

async function navigate(page: Page, name: string) {
  await openScreen(page, name);
}

async function fits(page: Page) {
  await expect
    .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    .toBe(true);
}

for (const screen of ["Movies", "Series"]) {
  test(`${screen} search submits and clears without moving keyboard focus`, async ({ page }) => {
    const unhandled = await designFixture(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await navigate(page, screen);
    const search = page.getByRole("searchbox", {
      name: `Search ${screen.toLowerCase()}`,
      exact: true,
    });
    const count = screen === "Movies" ? 6 : 1;
    await expect(page.locator(".media-poster")).toHaveCount(count);
    await search.fill(screen === "Movies" ? "Nightfall" : "Northern");
    await search.press("Enter");
    await expect(page.locator(".media-poster")).toHaveCount(1);
    await expect(search).toBeFocused();
    await search.fill("no-matching-title");
    await search.press("Enter");
    await expect(
      page.getByRole("heading", { name: `No matching ${screen.toLowerCase()}` }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Clear search", exact: true }).click();
    await expect(search).toHaveValue("");
    await expect(search).toBeFocused();
    await expect(page.locator(".media-poster")).toHaveCount(count);
    await expect(page.getByRole("button", { name: "Clear search", exact: true })).toHaveCount(0);
    await fits(page);
    expect(unhandled).toEqual([]);
  });
}

for (const width of [1440, 390, 320]) {
  test(`episode rows keep actions, versions and unavailable states usable at ${width}px`, async ({
    page,
  }, testInfo) => {
    const unhandled = await designFixture(page);
    const episodes: TelevisionEpisode[] = ["The Arrival", "A Long Way Home", "The Crossing"].map(
      (title, index) => ({
        id: `episode-${index}`,
        occurrence_id: `occurrence-${index}`,
        series_id: "design-series",
        title,
        number: index + 1,
        display_number: index + 1,
        display_season: 1,
        metadata_provenance: {},
        available: index !== 2,
        watched: false,
        release_pending: false,
        air_date: `2026-01-${String(index + 10).padStart(2, "0")}`,
        versions:
          index === 2
            ? []
            : [
                {
                  id: `item-${index}`,
                  title,
                  kind: "series",
                  library_id: "films",
                  protected: false,
                  metadata: {},
                },
              ],
      }),
    );
    episodes[1].versions.push({
      ...episodes[1].versions[0],
      id: "alternate",
      title: "Extended version",
    });
    await page.route("**/api/v1/television/series/design-series/episodes?*", (route) =>
      route.fulfill({ json: { items: episodes, next_cursor: null } }),
    );
    await page.route("**/api/v1/television/episodes/*/watched", async (route) => {
      const episode = episodes.find((episode) =>
        route.request().url().includes(`/${episode.id}/`),
      )!;
      episode.watched = route.request().postDataJSON().watched;
      await route.fulfill({ json: {} });
    });
    await page.setViewportSize({ width, height: 960 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("/");
    await navigate(page, "Series");
    await page.getByRole("button", { name: "Northern Lights", exact: true }).click();
    const list = page.getByRole("list", { name: "Episodes", exact: true });
    const first = list.getByRole("listitem").first();
    await expect(
      first.getByRole("button", { name: "Play Season 1, episode 1, The Arrival", exact: true }),
    ).toBeEnabled();
    await first.getByRole("button", { name: "Mark watched", exact: true }).click();
    await expect(
      first.getByRole("button", { name: "Mark unwatched", exact: true }),
    ).toHaveAttribute("aria-pressed", "true");
    await first.getByRole("button", { name: "Mark unwatched", exact: true }).click();
    await expect(first.getByRole("button", { name: "Mark watched", exact: true })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
    await expect(
      list.getByRole("combobox", { name: "Version", exact: true }).getByRole("option", {
        name: "Extended version",
        exact: true,
      }),
    ).toHaveCount(1);
    const unavailable = list.getByRole("listitem").last();
    await expect(unavailable.getByText("Unavailable", { exact: true })).toBeVisible();
    await expect(
      unavailable.getByRole("button", { name: "Mark watched", exact: true }),
    ).toBeDisabled();
    await expect(unavailable.getByRole("button", { name: /^Play / })).toBeDisabled();
    await fits(page);
    await page.screenshot({ path: testInfo.outputPath(`series-${width}.png`), fullPage: true });
    const accessibility = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
      .analyze();
    expect(accessibility.violations).toEqual([]);
    await page.getByRole("button", { name: "Back to series", exact: true }).click();
    await expect(page.getByRole("button", { name: "Northern Lights", exact: true })).toBeFocused();
    expect(unhandled).toEqual([]);
  });
}

test("discard confirmation isolates edits and restores the draft, scroll and trigger", async ({
  page,
}, testInfo) => {
  const unhandled = await designFixture(page);
  await page.setViewportSize({ width: 390, height: 600 });
  await page.goto("/");
  const card = page
    .locator(".media-poster")
    .filter({ has: page.getByRole("button", { name: "The Long Journey Home", exact: true }) });
  const trigger = card.getByRole("button", { name: "More for The Long Journey Home", exact: true });
  await trigger.click();
  await page.getByRole("menuitem", { name: "Edit metadata", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit metadata", exact: true });
  const overview = dialog.getByLabel("Overview", { exact: true });
  await overview.fill("An unfinished overview.");
  await overview.scrollIntoViewIfNeeded();
  const scroll = await dialog.evaluate((element) => element.scrollTop);
  await page.keyboard.press("Escape");
  await expect(dialog.getByRole("button", { name: "Keep editing", exact: true })).toBeFocused();
  await expect(overview).toBeHidden();
  await expect(dialog).toBeInViewport({ ratio: 1 });
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Discard changes", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Close metadata", exact: true })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(dialog.getByRole("button", { name: "Keep editing", exact: true })).toBeFocused();
  await page.screenshot({ path: testInfo.outputPath("discard-mobile.png") });
  const accessibility = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21aa"])
    .analyze();
  expect(accessibility.violations).toEqual([]);
  await page.keyboard.press("Escape");
  await expect(overview).toBeFocused();
  await expect(overview).toHaveValue("An unfinished overview.");
  expect(await dialog.evaluate((element) => element.scrollTop)).toBe(scroll);
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Close metadata", exact: true }).click();
  await expect(overview).toBeFocused();
  await page.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Discard changes", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.getByRole("menuitem", { name: "Edit metadata", exact: true }).click();
  await expect(overview).toHaveValue("");
  expect(unhandled).toEqual([]);
});
