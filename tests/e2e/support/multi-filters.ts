import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

export async function installMultiFilterFixtures(page: Page, screen: "Movies" | "Series") {
  const base = screen === "Movies" ? "/api/v1/movies" : "/api/v1/series";
  const rows = [
    {
      title: "Alpha",
      genres: ["Drama", "Romance"],
      tags: ["space", "time", "dance", "a,b & 日本語"],
    },
    { title: "Beta", genres: ["Drama"], tags: ["space"] },
    { title: "Gamma", genres: ["Romance"], tags: ["time"] },
  ].map((row, index) => ({
    ...row,
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    libraryId: "11111111-1111-4111-8111-111111111111",
    year: 2025,
    availableCount: 0,
    editionCount: 0,
    versionCount: 0,
    episodeCount: 0,
    watchedCount: 0,
    watched: false,
    protected: false,
    artwork: null,
    kind: "series",
  }));
  await page.route(`**${base}**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `${base}/facets`)
      return route.fulfill({
        json: {
          genres: ["Drama", "Romance"],
          tags: ["space", "time", "dance"],
          years: [],
          kinds: [],
          resolutions: [],
          categories: [],
          unavailable: false,
        },
      });
    if (url.pathname === base) {
      const tags: string[] = JSON.parse(url.searchParams.get("tags") ?? "[]");
      const genres: string[] = JSON.parse(url.searchParams.get("genres") ?? "[]");
      const query = (url.searchParams.get("query") ?? "").toLowerCase();
      return route.fulfill({
        json: {
          items: rows.filter(
            (row) =>
              tags.every((tag) => row.tags.includes(tag)) &&
              genres.every((genre) => row.genres.includes(genre)) &&
              (!query ||
                row.title.toLowerCase().includes(query) ||
                row.tags.some((tag) => tag.includes(query))),
          ),
          nextCursor: null,
        },
      });
    }
    const row = rows.find((row) => url.pathname === `${base}/${row.id}`);
    if (row) {
      const details = {
        keywords: row.tags,
        cast: [],
        crew: [],
        studios: [],
        networks: [],
        countries: [],
      };
      return route.fulfill({
        json:
          screen === "Movies"
            ? {
                movie: row,
                details,
                metadata: {},
                editions: [],
                selectedEditionId: null,
                extraCount: 0,
              }
            : {
                series: row,
                details,
                metadata: {},
                seasons: [],
                selectedOrder: { basis: "aired", orderId: null },
              },
      });
    }
    if (url.pathname.endsWith("/orders"))
      return route.fulfill({ json: { items: [], nextCursor: null } });
    if (url.pathname.endsWith("/episodes") || url.pathname.endsWith("/versions"))
      return route.fulfill({ json: { items: [], nextCursor: null } });
    await route.continue();
  });
}

export async function checkMultiFilters(page: Page, screen: "Movies" | "Series") {
  const posters = page.getByRole("list", { name: screen, exact: true }).getByRole("listitem");
  const genres = page.getByRole("button", { name: "Genres", exact: true });
  const tags = page.getByRole("button", { name: "Tags", exact: true });
  async function open(label: "Tags" | "Genres") {
    const trigger = label === "Tags" ? tags : genres;
    if (!(await trigger.isVisible())) await page.getByRole("button", { name: /^Filters/ }).click();
    await trigger.click();
    return page.getByRole("dialog", { name: label, exact: true });
  }
  await expect(posters).toHaveCount(3);
  let dialog = await open("Genres");
  await expect(dialog.getByRole("searchbox")).toBeFocused();
  await dialog.getByRole("checkbox", { name: "Drama", exact: true }).check();
  await dialog.getByRole("checkbox", { name: "Romance", exact: true }).check();
  await dialog.getByRole("searchbox").fill("unknown genre");
  await expect(dialog.getByText("No matches", { exact: true })).toBeVisible();
  await dialog.getByRole("searchbox").fill("");
  await expect(dialog.getByRole("checkbox", { name: "Drama", exact: true })).toBeChecked();
  expect(
    (
      await new AxeBuilder({ page })
        .include(".multi-filter-dialog")
        .withTags(["wcag2a", "wcag2aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(posters).toHaveCount(1);
  dialog = await open("Tags");
  const space = dialog.getByRole("checkbox", { name: "space", exact: true });
  await space.focus();
  await page.keyboard.press("Space");
  await expect(space).toBeChecked();
  await dialog.getByRole("checkbox", { name: "time", exact: true }).check();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(tags).toBeFocused();
  expect(new URL(page.url()).searchParams.getAll("tag")).toEqual(["space", "time"]);
  expect(new URL(page.url()).searchParams.getAll("genre")).toEqual(["Drama", "Romance"]);
  await page.reload();
  await expect(page.getByRole("button", { name: "Remove tag time", exact: true })).toBeVisible();
  await expect(posters).toHaveCount(1);
  await posters
    .getByRole("button", { name: screen === "Movies" ? "Alpha (2025)" : "Alpha", exact: true })
    .click();
  const detail = page.url();
  await page
    .getByRole("list", { name: "Tags", exact: true })
    .getByRole("button", { name: "dance", exact: true })
    .click();
  await expect(page.getByRole("button", { name: "Remove tag dance", exact: true })).toBeVisible();
  expect(new URL(page.url()).searchParams.getAll("tag")).toEqual(["space", "time", "dance"]);
  expect(new URL(page.url()).searchParams.getAll("genre")).toEqual(["Drama", "Romance"]);
  await page.goBack();
  await expect(page).toHaveURL(detail);
  await page.goBack();
  await expect(tags).toBeVisible();
  await page.getByRole("button", { name: "Remove tag time", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove tag space", exact: true })).toBeFocused();
  dialog = await open("Tags");
  await dialog.getByRole("searchbox").fill("SPACE");
  await expect(dialog.getByRole("checkbox", { name: "space", exact: true })).toBeChecked();
  await expect(dialog.getByRole("button", { name: /^Add / })).toHaveCount(0);
  await dialog.getByRole("searchbox").fill("a,b & 日本語");
  await dialog.getByRole("searchbox").press("Enter");
  await expect(dialog.getByRole("checkbox", { name: "a,b & 日本語", exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(posters).toHaveCount(1);
  await page.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect(posters).toHaveCount(3);
  dialog = await open("Tags");
  for (let index = 0; index < 10; index++) {
    await dialog.getByRole("searchbox").fill(`Custom tag ${index}`);
    await dialog.getByRole("searchbox").press("Enter");
  }
  await expect(dialog.getByRole("checkbox", { name: "space", exact: true })).toBeDisabled();
  await expect(dialog.getByRole("status")).toContainText("10 tags");
  await dialog.getByRole("checkbox", { name: "Custom tag 0", exact: true }).click();
  await expect(dialog.getByRole("checkbox", { name: "Custom tag 0", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("checkbox", { name: "space", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Clear tags", exact: true }).click();
  const long = "A long tag ".repeat(18).trim();
  await dialog.getByRole("searchbox").fill(long);
  await dialog.getByRole("searchbox").press("Enter");
  await dialog.getByRole("button", { name: "Done", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: `No matching ${screen.toLowerCase()}` }),
  ).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const collapse = page.getByRole("button", { name: /^Filters/ });
  if (await collapse.isVisible()) await collapse.click();
  await page.getByRole("button", { name: `Remove tag ${long}`, exact: true }).click();
  await expect(
    page.getByRole("searchbox", { name: `Search ${screen.toLowerCase()}`, exact: true }),
  ).toBeFocused();
  await expect(posters).toHaveCount(3);
}
