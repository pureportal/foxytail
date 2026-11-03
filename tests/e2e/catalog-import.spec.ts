import { test, expect } from "./fixtures";
import AxeBuilder from "@axe-core/playwright";

test.use({ storageState: process.env.CATALOG_AUTH_STATE });

test.beforeEach(async ({ page }) => {
  test.skip(
    !process.env.CATALOG_AUTH_STATE,
    "Uses the existing development services and a local verification session.",
  );
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("button", { name: "Movies", exact: true })
    .click();
  await expect(page.getByRole("region", { name: "Movie library" })).toHaveAttribute(
    "aria-busy",
    "false",
  );
});

for (const width of [1440, 768, 390, 320]) {
  test(`catalog dialog keyboard access and missing-provider recovery at ${width}px`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width, height: 960 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.route("**/api/v1/metadata/search/providers", (route) => route.fulfill({ json: [] }));
    const trigger = page.getByRole("button", { name: "Add title", exact: true });
    await trigger.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog", { name: "Add title", exact: true });
    await expect(dialog.getByText("Title search is unavailable.")).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeEnabled();
    await dialog.getByRole("button", { name: "Cancel", exact: true }).focus();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("button", { name: "Close", exact: true })).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    expect(
      (
        await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
          .analyze()
      ).violations,
    ).toEqual([]);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    await dialog.screenshot({
      path: testInfo.outputPath(`add-title-${width}.png`),
      animations: "disabled",
    });
    await expect(dialog).toHaveScreenshot(`add-title-${width}.png`, { animations: "disabled" });
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(trigger).toBeFocused();
    expect(errors).toEqual([]);
  });
}

test("search, advanced validation, failure retention, and duplicate-submit protection with provider contract fixtures", async ({
  page,
}) => {
  const libraries = await (await page.request.get("/api/v1/libraries")).json();
  const library = libraries.find(
    (entry: { kinds: string[]; protected: boolean }) =>
      entry.kinds.includes("movie") && !entry.protected,
  );
  expect(library).toBeTruthy();
  const provider = "11111111-1111-4111-8111-111111111111";
  const operation = "22222222-2222-4222-8222-222222222222";
  let query = "";
  await page.route("**/api/v1/metadata/search/providers", (route) =>
    route.fulfill({ json: [{ id: provider, provider: "tmdb", name: "TMDB", kinds: ["movie"] }] }),
  );
  await page.route("**/api/v1/metadata/search", async (route) => {
    query = route.request().postDataJSON().query;
    await route.fulfill({ status: 202, json: { id: operation } });
  });
  await page.route(`**/api/v1/provider-operations/${operation}`, (route) =>
    route.fulfill({
      json: {
        id: operation,
        operation: "search",
        state: "ready",
        error_code: null,
        expires_at: "2099-01-01T00:00:00Z",
        result: {
          type: "search",
          page: {
            page: 1,
            next_page: null,
            items:
              query === "Interstellar"
                ? [
                    {
                      title: "Interstellar",
                      year: 2014,
                      original_title: "Interstellar",
                      provider: "tmdb",
                      kind: "movie",
                      reference: { entity: "movie", id: "157336", locale: "en-US" },
                      artist: null,
                      disambiguation: null,
                    },
                  ]
                : [],
          },
        },
      },
    }),
  );
  let submissions = 0;
  let release!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/v1/libraries/*/catalog", async (route) => {
    submissions++;
    expect(route.request().postDataJSON().reference.id).toBe("157336");
    await held;
    await route.fulfill({ status: 502, json: { error: "provider_unavailable" } });
  });
  await page.setViewportSize({ width: 320, height: 844 });
  await page.getByRole("button", { name: "Add title", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Add title", exact: true });
  const input = dialog.getByRole("searchbox", { name: "Search titles" });
  await expect(input).toBeFocused();
  await dialog.getByRole("button", { name: "Advanced options", exact: true }).click();
  await dialog.getByLabel("Language", { exact: true }).fill("invalid language");
  await dialog.getByRole("button", { name: "Hide advanced options", exact: true }).click();
  await input.fill("Interstellar");
  await dialog.getByRole("button", { name: "Search titles", exact: true }).click();
  await expect(dialog.getByLabel("Language", { exact: true })).toBeFocused();
  await expect(
    dialog.getByRole("button", { name: "Hide advanced options", exact: true }),
  ).toHaveAttribute("aria-expanded", "true");
  await dialog.getByLabel("Language", { exact: true }).fill("en-US");
  await input.fill("No matching title");
  await dialog.getByRole("button", { name: "Search titles", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("No matching titles. Try another name.");
  await input.fill("Interstellar");
  await dialog.getByRole("button", { name: "Search titles", exact: true }).click();
  const add = dialog.getByRole("button", { name: "Add Interstellar", exact: true });
  await add.click();
  await expect(add).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeVisible();
  expect(submissions).toBe(1);
  release();
  await expect(dialog.getByRole("alert")).toBeVisible();
  await expect(input).toHaveValue("Interstellar");
  await expect(add).toBeEnabled();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  ).toBeTruthy();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test("fileless title details show provider metadata and keep unavailable playback disabled", async ({
  page,
}) => {
  const id = "33333333-3333-4333-8333-333333333333";
  const edition = "44444444-4444-4444-8444-444444444444";
  const movie = {
    id,
    title: "Interstellar",
    year: 2014,
    library_id: "55555555-5555-4555-8555-555555555555",
    protected: false,
    external_ids: { "tmdb:movie": { entity: "movie", id: "157336" } },
    edition_count: 1,
    version_count: 0,
    available_count: 0,
    watched: false,
    artwork: null,
    genres: ["Science Fiction"],
  };
  await page.route("**/api/v1/movies?**", (route) =>
    route.fulfill({ json: { items: [movie], next_cursor: null } }),
  );
  await page.route(`**/api/v1/movies/${id}`, (route) =>
    route.fulfill({
      json: {
        movie,
        metadata: {
          overview: "An overview returned by the metadata provider.",
          genres: ["Science Fiction"],
        },
        editions: [
          {
            id: edition,
            name: null,
            available_count: 0,
            version_count: 0,
            watched: false,
            resume: null,
          },
        ],
        selected_edition_id: edition,
        extra_count: 0,
      },
    }),
  );
  await page.route(`**/api/v1/movies/${id}/versions**`, (route) =>
    route.fulfill({ json: { items: [], next_cursor: null } }),
  );
  await page.getByLabel("Search movies", { exact: true }).fill("Interstellar");
  await page.getByLabel("Search movies", { exact: true }).press("Enter");
  const trigger = page
    .getByRole("list", { name: "Movies", exact: true })
    .getByRole("button", { name: "Interstellar (2014)", exact: true });
  await trigger.click();
  await expect(page.getByRole("heading", { name: "Interstellar", exact: true })).toBeFocused();
  await expect(
    page.getByText("An overview returned by the metadata provider.", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Science Fiction", { exact: true })).toBeVisible();
  await expect(page.getByText("Not on disk", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Play movie", exact: true })).toBeDisabled();
  await expect(
    page.getByRole("button", { name: "Versions and chapters", exact: true }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Back to movies", exact: true }).click();
  await expect(trigger).toBeFocused();
});

test("the development catalog contains 64 real fileless titles and opens real movie and series records", async ({
  page,
}, testInfo) => {
  const libraries = await (await page.request.get("/api/v1/libraries")).json();
  for (const [name, path, count] of [
    ["TMDB movies", "/api/v1/movies", 52],
    ["TMDB series", "/api/v1/television/series", 12],
  ] as const) {
    const library = libraries.find((entry: { name: string }) => entry.name === name);
    expect(library).toBeTruthy();
    const response = await page.request.get(`${path}?library_id=${library.id}&limit=200`);
    expect(response.ok()).toBeTruthy();
    const result = await response.json();
    expect(result.items).toHaveLength(count);
    for (const entry of result.items) {
      expect(entry.available_count).toBe(0);
      if (path.includes("movies")) expect(entry.version_count).toBe(0);
    }
  }
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.getByLabel("Search movies", { exact: true }).fill("Interstellar");
  await page.getByLabel("Search movies", { exact: true }).press("Enter");
  const trigger = page
    .getByRole("list", { name: "Movies", exact: true })
    .getByRole("button", { name: /^Interstellar(?: \(\d{4}\))?$/ });
  await trigger.click();
  await expect(page.getByRole("heading", { name: "Interstellar", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Play movie", exact: true })).toBeDisabled();
  await expect(page.getByText("Not on disk", { exact: true })).toBeVisible();
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 960 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    ).toBeTruthy();
    await page.screenshot({ path: testInfo.outputPath(`real-movie-${width}.png`) });
  }
  await page.getByRole("button", { name: "Back to movies", exact: true }).click();
  await expect(trigger).toBeFocused();
  await page
    .getByRole("navigation", { name: "Main", exact: true })
    .getByRole("button", { name: "Series", exact: true })
    .click();
  await page.getByLabel("Search series", { exact: true }).fill("Breaking Bad");
  await page.getByLabel("Search series", { exact: true }).press("Enter");
  await page
    .getByRole("list", { name: "Series", exact: true })
    .getByRole("button", { name: "Breaking Bad", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "Breaking Bad", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Play next", exact: true })).toBeDisabled();
  await expect(page.locator(".episode-filters")).toBeHidden();
  expect(
    (
      await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"])
        .analyze()
    ).violations,
  ).toEqual([]);
  await page.screenshot({ path: testInfo.outputPath("real-series-320.png") });
  expect(errors).toEqual([]);
});
