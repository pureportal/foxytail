import { expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const actor = "Lupita Nyong'o";
const studio = "A & B, 日本語 Studios";
const firstId = "00000000-0000-4000-8000-000000000001";

export async function installRelatedTitleFixtures(page: Page, screen: "Movies" | "Series") {
  const base = screen === "Movies" ? "/api/v1/movies" : "/api/v1/series";
  const rows = ["Alpha", "Beta", "Gamma"].map((title, index) => ({
    id: `00000000-0000-4000-8000-00000000000${index + 1}`,
    libraryId: "11111111-1111-4111-8111-111111111111",
    title,
    year: 2025,
    genres: ["Drama"],
    availableCount: 0,
    editionCount: 0,
    versionCount: 0,
    episodeCount: 0,
    watchedCount: 0,
    watched: false,
    protected: false,
    artwork: null,
    externalIds: {},
    kind: "series",
  }));
  await page.route(`**${base}**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === `${base}/facets`)
      return route.fulfill({
        json: {
          genres: ["Drama"],
          tags: [],
          years: [],
          kinds: [],
          resolutions: [],
          categories: [],
          unavailable: true,
        },
      });
    if (url.pathname === base) {
      const related = JSON.parse(url.searchParams.get("related") ?? "null");
      const query = url.searchParams.get("query");
      const matches = related
        ? rows.slice(0, 1)
        : rows.filter((row) => !query || row.title.includes(query));
      return route.fulfill({ json: { items: matches, nextCursor: null } });
    }
    const row = rows.find((row) => url.pathname === `${base}/${row.id}`);
    if (row) {
      const details = {
        keywords: [],
        genres: ["Drama"],
        ratings: [],
        cast: [
          { name: "Another actor", role: "Lead", profile: null },
          { name: actor, role: "Nakia", profile: null },
          ...Array.from({ length: 10 }, (_, index) => ({
            name: `Supporting actor ${index + 1}`,
            role: "Ensemble",
            profile: null,
          })),
        ],
        crew: [
          { name: "Ava DuVernay", role: "Director", profile: null },
          { name: "Rachel Morrison", role: "Director of Photography", profile: null },
        ],
        studios: [studio, "A very long production company name that should wrap on narrow screens"],
        networks: ["Network One"],
        countries: ["United States"],
        collection: "The Collection",
        originalLanguage: "en",
        releaseDate: "2025-01-01",
        overview: "A journey brings an unexpected group together.",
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
    if (url.pathname.endsWith("/languages")) return route.fulfill({ json: {} });
    if (url.pathname.endsWith("/metadata-links")) return route.fulfill({ json: { manual: false } });
    if (
      url.pathname.endsWith("/orders") ||
      url.pathname.endsWith("/episodes") ||
      url.pathname.endsWith("/versions")
    )
      return route.fulfill({ json: { items: [], nextCursor: null } });
    await route.continue();
  });
  await page.route("**/api/v1/people/**", (route) =>
    route.fulfill({
      json: {
        name: decodeURIComponent(new URL(route.request().url()).pathname.split("/").at(-1)!),
        profile: null,
        titles: rows.slice(0, 2).map(({ id, title, year }) => ({
          type: screen === "Movies" ? "movie" : "series",
          id,
          title,
          year,
          role: "Nakia",
          artwork: null,
          watched: false,
        })),
      },
    }),
  );
}

async function failPersonDetails(page: Page) {
  await page.route("**/api/v1/person-details?**", (route) =>
    route.fulfill({ status: 502, json: { code: "provider_unavailable" } }),
  );
}

export async function checkRelatedTitles(page: Page, screen: "Movies" | "Series") {
  const path = `/${screen.toLowerCase()}`;
  const origin = new URL(page.url()).origin;
  const detail = `${origin}${path}/${firstId}?q=Alpha&genre=Drama&available=1`;
  await page.goto(detail);
  await expect(page.getByRole("heading", { name: "Alpha", exact: true })).toBeVisible();
  const cast = page.getByRole("region", { name: "Cast", exact: true });
  const actorButton = cast.getByRole("button", { name: `${actor} Nakia`, exact: true });
  const nextCast = cast.getByRole("button", { name: "Next cast", exact: true });
  const previousCast = cast.getByRole("button", { name: "Previous cast", exact: true });
  await expect(previousCast).toBeDisabled();
  await nextCast.click();
  await expect(previousCast).toBeEnabled();
  await expect
    .poll(() => cast.locator("ul").evaluate((element) => element.scrollLeft))
    .toBeGreaterThan(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await cast
    .getByRole("button", { name: "Supporting actor 10 Ensemble", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(nextCast).toBeDisabled();
  await expect(
    cast.getByRole("button", { name: "Supporting actor 10 Ensemble", exact: true }),
  ).toBeInViewport();
  const end = await cast.locator("ul").evaluate((element) => element.scrollLeft);
  await previousCast.click();
  await expect
    .poll(() => cast.locator("ul").evaluate((element) => element.scrollLeft))
    .toBeLessThan(end);
  await cast
    .getByRole("button", { name: "Another actor Lead", exact: true })
    .scrollIntoViewIfNeeded();
  await expect(previousCast).toBeDisabled();
  await page.keyboard.press("Tab");
  await actorButton.focus();
  await expect(actorButton).toBeFocused();
  await expect(actorButton).toHaveCSS("outline-style", "solid");
  await expect(actorButton).toHaveCSS("outline-width", "2px");
  await failPersonDetails(page);
  await actorButton.press("Enter");
  await expect(page.getByRole("heading", { name: actor, exact: true })).toBeVisible();
  await expect(
    page.getByRole("region", { name: "In your library", exact: true }).getByRole("listitem"),
  ).toHaveCount(2);
  await page.reload();
  await expect(page.getByRole("heading", { name: actor, exact: true })).toBeVisible();
  await page.goBack();
  await expect(actorButton).toBeVisible();
  for (const name of ["Ava DuVernay", "Rachel Morrison"]) {
    await page.goto(detail);
    await page.getByRole("button", { name, exact: true }).click();
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  }
  await page.goto(detail);
  const studioButton = page.getByRole("button", { name: studio, exact: true });
  await studioButton.click();
  const posters = page.getByRole("list", { name: screen, exact: true }).getByRole("listitem");
  await expect(posters).toHaveCount(1);
  const chip = page.getByRole("button", { name: `Remove studio ${studio}`, exact: true });
  await expect(chip).toBeVisible();
  if (page.viewportSize()!.width <= 600) {
    await expect(page.getByRole("button", { name: /^Filters/ })).toHaveAttribute(
      "aria-expanded",
      "false",
    );
    await expect(chip).toBeInViewport();
  }
  expect(new URL(page.url()).searchParams.has("q")).toBe(false);
  expect(new URL(page.url()).searchParams.has("available")).toBe(false);
  expect(new URL(page.url()).searchParams.has("genre")).toBe(false);
  await page.reload();
  await expect(posters).toHaveCount(1);
  await page.goBack();
  await expect(studioButton).toBeVisible();
  await page.goForward();
  await expect(chip).toBeVisible();
  await chip.click();
  await expect(posters).toHaveCount(3);
  await expect(
    page.getByRole("searchbox", { name: `Search ${screen.toLowerCase()}`, exact: true }),
  ).toBeFocused();
  for (const [name, kind, field, value] of [
    ["Network One", "network", "networks", "Network One"],
    ["United States", "country", "countries", "United States"],
    ["The Collection", "collection", "collection", "The Collection"],
    ["English", "language", "original_language", "en"],
  ]) {
    await page.goto(detail);
    await page.getByRole("button", { name, exact: true }).click();
    await expect(posters).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: `Remove ${kind} ${value}`, exact: true }),
    ).toBeVisible();
    expect(JSON.parse(new URL(page.url()).searchParams.get("related")!)).toEqual({
      field,
      value,
    });
  }
  await page.goto(detail);
  await actorButton.scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const lastActor = cast.getByRole("button", { name: "Supporting actor 10 Ensemble", exact: true });
  await lastActor.scrollIntoViewIfNeeded();
  await expect(lastActor).toBeInViewport();
  await page.getByRole("button", { name: studio, exact: true }).scrollIntoViewIfNeeded();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  const accessibility = await new AxeBuilder({ page }).include(".media-catalog").analyze();
  expect(accessibility.violations).toEqual([]);
}
