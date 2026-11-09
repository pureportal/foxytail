import { expect, openScreen, test, type Page } from "./fixtures";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

const movie = (id: string, title: string) => ({
  id,
  library_id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
  title,
  year: 2016,
  external_ids: {},
  protected: false,
  edition_count: 1,
  version_count: 1,
  available_count: 1,
  watched: false,
  genres: [],
  artwork: null,
});

test("movies and series offer the same anime category tabs", async ({ page }) => {
  const anime = movie("4d1f0c4e-2b7a-4c3e-9a1d-6f5e4d3c2b1a", "Your Name.");
  const standard = movie("5e2a1d5f-3c8b-4d4f-8b2e-7a6f5e4d3c2b", "Heat");
  const requested: string[] = [];
  await page.route("**/api/v1/movies/facets", (route) =>
    route.fulfill({
      json: {
        tags: [],
        genres: [],
        categories: ["standard", "anime"],
        years: [],
        unavailable: false,
        resolutions: [],
      },
    }),
  );
  await page.route("**/api/v1/movies?**", async (route) => {
    const category = new URL(route.request().url()).searchParams.get("category") ?? "";
    requested.push(category);
    const items =
      category === "anime" ? [anime] : category === "standard" ? [standard] : [standard, anime];
    await route.fulfill({ json: { items, next_cursor: null } });
  });
  await page.route("**/api/v1/television/series/facets", (route) =>
    route.fulfill({
      json: {
        tags: [],
        genres: [],
        categories: ["standard", "anime"],
        unavailable: false,
        resolutions: [],
      },
    }),
  );

  await signIn(page);
  await openScreen(page, "Movies");
  const movieTabs = page.getByRole("navigation", { name: "Movie categories", exact: true });
  await expect(movieTabs.getByRole("button")).toHaveText(["All", "Movies", "Anime"]);
  const grid = page.getByRole("region", { name: "Movie library", exact: true });
  await expect(grid.getByText("Heat", { exact: true })).toBeVisible();
  await movieTabs.getByRole("button", { name: "Anime", exact: true }).click();
  await expect(grid.getByText("Your Name.", { exact: true })).toBeVisible();
  await expect(grid.getByText("Heat", { exact: true })).toHaveCount(0);
  await expect(movieTabs.getByRole("button", { name: "Anime", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  expect(page.url()).toContain("category=anime");
  expect(requested).toContain("anime");

  await openScreen(page, "Series");
  const seriesTabs = page.getByRole("navigation", { name: "Series categories", exact: true });
  await expect(seriesTabs.getByRole("button")).toHaveText(["All", "Series", "Anime"]);
  const seriesRequest = page.waitForRequest(
    (request) =>
      request.url().includes("/api/v1/television/series?") &&
      new URL(request.url()).searchParams.get("category") === "anime",
  );
  await seriesTabs.getByRole("button", { name: "Anime", exact: true }).click();
  await seriesRequest;
  expect(page.url()).toContain("category=anime");
});
