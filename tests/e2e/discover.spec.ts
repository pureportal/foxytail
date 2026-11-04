import { expect, openScreen, test, type Page } from "./fixtures";

const movie = (id: number, title: string, extra: Record<string, unknown> = {}) => ({
  id: String(id),
  entity: "movie",
  kind: "movie",
  title,
  original_title: null,
  year: 2026,
  release_date: "2026-05-01",
  overview: `${title} overview`,
  rating: 7.4,
  votes: 120,
  poster: null,
  backdrop: null,
  genres: [27],
  original_language: "en",
  in_library: false,
  request: null,
  ...extra,
});

const integrationId = "18d277f9-f095-4ca3-a92e-deca44446e19";
const libraryId = "8c2d5a4e-6c1b-4f0e-9d37-2f1ad9b0c111";
const downloaderId = "9b1c7a2e-5d43-4a7f-8e21-3c4bd8a1e222";
const indexerId = "7a3e1f5d-2c64-4b8a-9f10-4d5ce9b2f333";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

async function mockDiscover(page: Page) {
  const calls: string[] = [];
  await page.route("**/api/v1/discover?**", async (route) => {
    const url = new URL(route.request().url());
    calls.push(url.search);
    const list = url.searchParams.get("list");
    const query = url.searchParams.get("query");
    const items = query
      ? [movie(11, "Searched Title")]
      : list === "trending"
        ? [movie(1, "Owned Title", { in_library: true }), movie(2, "Fresh Title")]
        : list === "new"
          ? [movie(3, "Released Title")]
          : [movie(4, `${list} Title`)];
    await route.fulfill({
      json: { integration_id: integrationId, items, page: 1, total_pages: 1 },
    });
  });
  await page.route("**/api/v1/discover/genres?**", (route) =>
    route.fulfill({ json: [{ id: 27, name: "Horror" }] }),
  );
  await page.route("**/api/v1/discover/details?**", (route) =>
    route.fulfill({
      json: { tagline: null, runtime: 98, status: "Released", genres: ["Horror"], seasons: [] },
    }),
  );
  return calls;
}

test("discovers titles and requests one into the chosen library", async ({ page }) => {
  const calls = await mockDiscover(page);
  await page.route("**/api/v1/libraries", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      json: [
        {
          id: libraryId,
          name: "Movies 4K",
          kinds: ["movie"],
          folders: [
            {
              id: "5f0e2b7a-1c4d-4e8f-9a6b-3d2c1b0a9f88",
              kind: "movie",
              path: "/media/movies-4k",
              available: true,
              free_bytes: 500_000_000_000,
              total_bytes: 1_000_000_000_000,
            },
          ],
          managed: true,
          protected: false,
          balanced: false,
          available: true,
          count: 0,
          scanned_at: null,
        },
      ],
    });
  });
  await page.route("**/api/v1/integrations", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      json: [
        {
          id: integrationId,
          kind: "tmdb",
          name: "TMDB",
          base_url: "https://tmdb",
          enabled: true,
          can_import: false,
        },
        {
          id: indexerId,
          kind: "newznab",
          name: "Indexer",
          base_url: "https://index",
          enabled: true,
          can_import: false,
        },
        {
          id: downloaderId,
          kind: "sabnzbd",
          name: "SABnzbd",
          base_url: "http://sab",
          enabled: true,
          can_import: true,
        },
      ],
    });
  });
  let requested: Record<string, unknown> | null = null;
  let monitor: Record<string, unknown> | null = null;
  const requestId = "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9";
  await page.route("**/api/v1/requests/from-provider", async (route) => {
    requested = route.request().postDataJSON();
    await route.fulfill({ status: 202, json: { id: "op" } });
  });
  await page.route("**/api/v1/provider-operations/op", (route) =>
    route.fulfill({
      json: {
        id: "op",
        operation: "request",
        state: "ready",
        result: { type: "request", request: { id: requestId, status: "monitoring" } },
        error_code: null,
        expires_at: new Date(Date.now() + 60000).toISOString(),
      },
    }),
  );
  await page.route(`**/api/v1/requests/${requestId}/search-monitor`, async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: null });
    monitor = route.request().postDataJSON();
    await route.fulfill({ json: {} });
  });

  await signIn(page);
  await openScreen(page, "Discover");
  const trending = page.getByRole("region", { name: "Trending", exact: true });
  await expect(trending.getByText("Fresh Title")).toBeVisible();
  await expect(trending.getByText("In library")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "New releases", exact: true }).getByText("Released Title"),
  ).toBeVisible();
  expect(calls.some((search) => search.includes("list=new"))).toBe(true);

  await trending.getByRole("button", { name: /Fresh Title/ }).click();
  const dialog = page.getByRole("dialog", { name: "Fresh Title", exact: true });
  await expect(dialog.getByRole("combobox", { name: "Save to", exact: true })).toHaveValue(
    libraryId,
  );
  await dialog.getByRole("button", { name: "Request", exact: true }).click();
  await expect(dialog.getByText("Requested.")).toBeVisible();
  expect(requested).toMatchObject({
    integration_id: integrationId,
    kind: "movie",
    reference: { entity: "movie", id: "2", locale: "en-US" },
    scope: { type: "title" },
  });
  expect(monitor).toMatchObject({
    indexer_id: indexerId,
    enabled: true,
    automatic: { downloader_id: downloaderId, library_id: libraryId, category: "" },
    decision_profile_id: "7b5b3c10-58a4-4e6f-9a31-0d3c6a1f0001",
  });
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();

  await page.getByRole("searchbox", { name: "Search titles", exact: true }).fill("searched");
  await expect(page.getByRole("button", { name: /Searched Title/ })).toBeVisible();
  await expect(page).toHaveURL(/q=searched/);
  expect(calls.some((search) => search.includes("query=searched"))).toBe(true);
});

test("shows what is missing before downloads can start", async ({ page }) => {
  await mockDiscover(page);
  await signIn(page);
  await page.goto("/discover");
  const trending = page.getByRole("region", { name: "Trending", exact: true });
  await trending.getByRole("button", { name: /Fresh Title/ }).click();
  const dialog = page.getByRole("dialog", { name: "Fresh Title", exact: true });
  await expect(dialog.getByText("Add an indexer to download automatically.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Open Settings", exact: true })).toBeVisible();
});

test("keeps the poster grid usable on a phone", async ({ page }) => {
  await mockDiscover(page);
  await signIn(page);
  await page.setViewportSize({ width: 390, height: 780 });
  await page.goto("/discover?list=popular");
  await expect(page.getByRole("button", { name: /popular Title/ })).toBeVisible();
  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(
    page
      .getByRole("navigation", { name: "Main", exact: true })
      .getByRole("button", { name: "Discover", exact: true }),
  ).toBeVisible();
});
