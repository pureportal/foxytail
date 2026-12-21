import { expect, test, type Page, enterCredentials } from "./fixtures";
import { designFixture } from "./support/design-fixture";

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

test("command palette opens from the keyboard and the header and navigates to pages and titles", async ({
  page,
}) => {
  const movieId = "4d1f0c4e-2b7a-4c3e-9a1d-6f5e4d3c2b1a";
  await page.route("**/api/v1/movies?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("query") !== "harbor") return route.fallback();
    await route.fulfill({
      json: {
        items: [
          {
            id: movieId,
            libraryId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
            title: "The Glass Harbor",
            year: 2024,
            externalIds: {},
            protected: false,
            editionCount: 1,
            versionCount: 1,
            availableCount: 1,
            watched: false,
            genres: [],
            artwork: null,
          },
        ],
        nextCursor: null,
      },
    });
  });
  await page.route("**/api/v1/series?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("query") !== "harbor") return route.fallback();
    await route.fulfill({ json: { items: [], nextCursor: null } });
  });
  await signIn(page);

  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Search" });
  const input = palette.getByRole("combobox");
  await expect(input).toBeFocused();
  await input.fill("requests");
  await palette.getByRole("option", { name: "Requests", exact: true }).click();
  await expect(palette).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Requests", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/requests$/);

  await page.getByRole("button", { name: "Search titles and pages", exact: true }).click();
  await expect(input).toBeFocused();
  await input.fill("appearance");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings\/appearance$/);
  await expect(page.getByRole("tab", { name: "Appearance", exact: true })).toHaveAttribute(
    "aria-selected",
    "true",
  );

  await page.keyboard.press("Control+k");
  await input.fill("harbor");
  const result = palette.getByRole("option", { name: /The Glass Harbor/ });
  await expect(result).toContainText("Movie · 2024");
  await result.click();
  await expect(page).toHaveURL(new RegExp(`/movies/${movieId}$`));

  await page.keyboard.press("Control+k");
  await expect(input).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(palette).toHaveCount(0);
});

test("command palette finds franchises, filters by category and scrolls long results", async ({
  page,
}) => {
  const unhandled = await designFixture(page);
  const movie = (index: number) => ({
    id: `star-${index}`,
    libraryId: "films",
    title: `Star Wars Episode ${index}`,
    year: 1976 + index,
    externalIds: {},
    protected: false,
    editionCount: 1,
    versionCount: 1,
    availableCount: 1,
    watched: false,
    favorite: false,
    genres: [],
    artwork: null,
  });
  const empty = { json: { items: [], nextCursor: null } };
  await page.route("**/api/v1/movies?**", (route) =>
    route.fulfill({
      json: {
        items: Array.from(
          { length: Number(new URL(route.request().url()).searchParams.get("limit")) },
          (_, index) => movie(index + 1),
        ),
        nextCursor: null,
      },
    }),
  );
  await page.route("**/api/v1/series?**", (route) => route.fulfill(empty));
  await page.route("**/api/v1/books?**", (route) => route.fulfill(empty));
  await page.route("**/api/v1/albums?**", (route) => route.fulfill(empty));
  const franchiseQueries: string[] = [];
  await page.route("**/api/v1/franchises?**", (route) => {
    franchiseQueries.push(new URL(route.request().url()).searchParams.get("query") ?? "");
    return route.fulfill({
      json: {
        items: [
          {
            id: "tmdb:10",
            kind: "collection",
            name: "Star Wars Collection",
            poster: null,
            backdrop: null,
            partCount: 9,
            movieCount: 9,
            seriesCount: 0,
            ownedCount: 6,
            watchedCount: 2,
            started: true,
          },
        ],
        nextCursor: null,
      },
    });
  });
  await page.goto("/");
  await page.getByRole("button", { name: "Search titles and pages", exact: true }).click();
  const palette = page.getByRole("dialog", { name: "Search" });
  await palette.getByRole("combobox").fill("star wars");
  await expect(palette.getByRole("option", { name: /Star Wars Collection/ })).toBeVisible();
  await palette
    .getByRole("group", { name: "Search in" })
    .getByRole("button", { name: "Movies" })
    .click();
  await expect(palette.getByRole("combobox")).toHaveAttribute("placeholder", "Search movies");
  await expect(palette.getByRole("option")).toHaveCount(20);
  const last = palette.getByRole("option", { name: /Star Wars Episode 20/ });
  await palette.locator(".command-list").hover();
  await page.mouse.wheel(0, 5000);
  await expect(last).toBeInViewport();
  await palette
    .getByRole("group", { name: "Search in" })
    .getByRole("button", { name: "Franchises" })
    .click();
  await palette.getByRole("option", { name: /Star Wars Collection/ }).click();
  await expect(page).toHaveURL(/\/franchises\/tmdb%3A10$/);
  expect(franchiseQueries).toContain("star wars");
  expect(unhandled.filter((request) => !request.includes("/franchises/"))).toEqual([]);
});
