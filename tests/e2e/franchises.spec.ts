import { test, expect, type Page } from "./fixtures";
import { designFixture } from "./support/design-fixture";
import { discoverDetails } from "./support/discover-details";

const summary = {
  id: "collection-10",
  kind: "collection",
  name: "Star Wars Collection",
  poster: null,
  backdrop: null,
  partCount: 4,
  movieCount: 4,
  seriesCount: 0,
  ownedCount: 2,
  watchedCount: 1,
  started: true,
};

function movie(id: string, title: string, watched: boolean) {
  return {
    id,
    libraryId: "films",
    title,
    year: null,
    externalIds: {},
    protected: false,
    editionCount: 1,
    versionCount: 1,
    availableCount: 1,
    watched,
    favorite: false,
    genres: [],
  };
}

function part(key: string, title: string, date: string, owned?: ReturnType<typeof movie>) {
  return {
    key,
    entity: "movie",
    providerId: key.split(":")[1],
    title,
    releaseDate: date,
    overview: null,
    poster: null,
    backdrop: null,
    movie: owned ?? null,
    series: null,
    request: null,
  };
}

const detail = {
  franchise: summary,
  overview: "A galaxy far away.",
  integrationId: "tmdb",
  parts: [
    part("movie:11", "A New Hope", "1977-05-25", movie("design-1", "A New Hope", true)),
    part("movie:1891", "The Empire Strikes Back", "1980-05-20", movie("design-2", "Empire", false)),
    part("movie:1892", "Return of the Jedi", "1983-05-25"),
    part("movie:1893", "The Phantom Menace", "1999-05-19"),
  ],
  orders: [
    {
      key: "release",
      label: "Release",
      groups: [{ label: null, parts: ["movie:11", "movie:1891", "movie:1892", "movie:1893"] }],
    },
    {
      key: "story",
      label: "Story",
      groups: [
        { label: "Prequel trilogy", parts: ["movie:1893"] },
        { label: "Original trilogy", parts: ["movie:11", "movie:1891", "movie:1892"] },
      ],
    },
  ],
  related: [{ id: "universe-star-wars", kind: "universe", name: "Star Wars" }],
  autoRequest: { enabled: false, requested: 0, lastRunAt: null, lastError: null },
};

async function franchiseFixture(page: Page) {
  await designFixture(page);
  await page.route("**/api/v1/franchises**", (route) => {
    const url = new URL(route.request().url());
    return route.fulfill({
      json: url.pathname.endsWith("/collection-10")
        ? detail
        : { items: [summary], nextCursor: null },
    });
  });
  await page.route("**/api/v1/title-details**", (route) =>
    route.fulfill({
      json: discoverDetails(detail.integrationId),
    }),
  );
}

function titles(page: Page) {
  return page.locator(".franchise-part-text strong");
}

test("movie details lead to a franchise with switchable watch orders", async ({ page }) => {
  await franchiseFixture(page);
  await page.goto("/movies/design-1");
  const section = page.getByRole("region", { name: "Franchises" });
  await expect(section.getByRole("button", { name: /^Star Wars Collection/ })).toContainText(
    "1 of 4 watched",
  );
  await section.getByRole("button", { name: /^Star Wars Collection/ }).click();
  await expect(page).toHaveURL(/\/franchises\/collection-10$/);
  await expect(page.getByRole("heading", { name: "Star Wars Collection", level: 1 })).toBeFocused();
  await expect(titles(page)).toHaveText([
    "A New Hope",
    "The Empire Strikes Back",
    "Return of the Jedi",
    "The Phantom Menace",
  ]);
  await expect(
    page.getByRole("button", { name: "Continue with The Empire Strikes Back" }),
  ).toBeVisible();
  const order = page.getByRole("navigation", { name: "Watch order" });
  await order.getByRole("button", { name: "Story" }).click();
  await expect(page.getByRole("heading", { name: "Prequel trilogy" })).toBeVisible();
  await expect(titles(page).first()).toHaveText("The Phantom Menace");
  await page.reload();
  await expect(order.getByRole("button", { name: "Story" })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await page.getByRole("button", { name: "In library", exact: true }).click();
  await expect(titles(page)).toHaveText(["A New Hope", "The Empire Strikes Back"]);
  await page.getByRole("button", { name: "In library", exact: true }).click();
  const missing = page.getByRole("button", { name: /^Return of the Jedi/ });
  await missing.click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(["Details", "Request"]);
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^A New Hope/ }).click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText(["Play", "Details"]);
  await page.keyboard.press("Escape");
  await missing.click();
  await expect(page.getByRole("heading", { name: "Return of the Jedi", level: 1 })).toBeFocused();
});

test("movies offer franchises as a view with progress", async ({ page }) => {
  await franchiseFixture(page);
  await page.goto("/movies");
  await page
    .getByRole("navigation", { name: "Movies views" })
    .getByRole("button", { name: "Franchises", exact: true })
    .click();
  await expect(page).toHaveURL(/\/franchises$/);
  await expect(page.getByRole("heading", { name: "Movies", level: 1 })).toBeVisible();
  await expect(
    page.locator(".navigation-sidebar").getByRole("button", { name: "Movies", exact: true }),
  ).toHaveAttribute("aria-current", "page");
  await expect(
    page.locator(".navigation-sidebar").getByRole("button", { name: "Franchises" }),
  ).toHaveCount(0);
  await page.goto("/franchises?media=series");
  await expect(page.getByRole("heading", { name: "Series", level: 1 })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No franchises yet" })).toBeVisible();
  await page.goto("/franchises");
  await page.getByRole("button", { name: "In progress" }).click();
  await page.getByRole("button", { name: /^Star Wars Collection/ }).click();
  await expect(page.getByRole("button", { name: "Star Wars", exact: true })).toBeVisible();
});

test("an administrator turns on auto download for a whole franchise", async ({ page }) => {
  await franchiseFixture(page);
  let state = detail.autoRequest;
  const saved: unknown[] = [];
  await page.route("**/api/v1/franchises/collection-10/auto-request", async (route) => {
    const body = route.request().postDataJSON() as { enabled: boolean };
    saved.push(body);
    state = { ...state, enabled: body.enabled };
    await route.fulfill({ json: state });
  });
  await page.route("**/api/v1/franchises/collection-10", (route) =>
    route.fulfill({ json: { ...detail, autoRequest: state } }),
  );
  await page.goto("/franchises/collection-10");
  await page.getByRole("button", { name: "Auto download", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Auto download Star Wars Collection" });
  await dialog.getByRole("button", { name: "Turn on", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  expect(saved).toEqual([{ enabled: true }]);
  const toggle = page.getByRole("button", { name: "Auto download is on", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "true");
  await toggle.click();
  await page.getByRole("button", { name: "Turn off", exact: true }).click();
  await expect(page.getByRole("button", { name: "Auto download", exact: true })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(saved).toEqual([{ enabled: true }, { enabled: false }]);
});
