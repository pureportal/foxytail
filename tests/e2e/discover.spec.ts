import { expect, openScreen, test, type Page, enterCredentials } from "./fixtures";

const movie = (id: number, title: string, extra: Record<string, unknown> = {}) => ({
  id: String(id),
  entity: "movie",
  kind: "movie",
  title,
  originalTitle: null,
  year: 2026,
  releaseDate: "2026-05-01",
  overview: `${title} overview`,
  rating: 7.4,
  votes: 120,
  poster: null,
  backdrop: null,
  creators: [],
  format: null,
  genres: [27],
  originalLanguage: "en",
  inLibrary: false,
  request: null,
  ...extra,
});

const integrationId = "18d277f9-f095-4ca3-a92e-deca44446e19";
const libraryId = "8c2d5a4e-6c1b-4f0e-9d37-2f1ad9b0c111";
const indexerId = "7a3e1f5d-2c64-4b8a-9f10-4d5ce9b2f333";

async function mockAcquisitionIntegrations(page: Page) {
  await page.route(
    (url) => url.pathname === "/api/v1/integrations",
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await route.fulfill({
        json: {
          nextCursor: null,
          items: [
            {
              id: integrationId,
              kind: "tmdb",
              name: "TMDB",
              baseUrl: "https://tmdb",
              enabled: true,
            },
            {
              id: indexerId,
              kind: "newznab",
              name: "Indexer",
              baseUrl: "https://index",
              enabled: true,
            },
          ],
        },
      });
    },
  );
}

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

async function mockDiscover(page: Page) {
  const calls: string[] = [];
  await page.route("**/api/v1/featured-titles?**", async (route) => {
    const url = new URL(route.request().url());
    calls.push(url.search);
    const list = url.searchParams.get("list");
    const query = url.searchParams.get("query");
    const items = query
      ? [movie(11, "Searched Title")]
      : list === "trending"
        ? [movie(1, "Owned Title", { inLibrary: true }), movie(2, "Fresh Title")]
        : list === "new"
          ? [movie(3, "Released Title")]
          : [movie(4, `${list} Title`)];
    await route.fulfill({
      json: { integrationId: integrationId, items, nextCursor: null },
    });
  });
  await page.route("**/api/v1/genres?**", (route) =>
    route.fulfill({ json: { items: [{ id: "27", name: "Horror" }], nextCursor: null } }),
  );
  await page.route("**/api/v1/title-details?**", (route) =>
    route.fulfill({
      json: { tagline: null, runtime: 98, status: "Released", genres: ["Horror"], seasons: [] },
    }),
  );
  return calls;
}

test("discovers titles and requests one into the chosen library", async ({ page }) => {
  const calls = await mockDiscover(page);
  await page.route(
    (url) => url.pathname === "/api/v1/libraries",
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await route.fulfill({
        json: {
          nextCursor: null,
          items: [
            {
              id: libraryId,
              name: "Movies 4K",
              kinds: ["movie"],
              folders: [
                {
                  id: "5f0e2b7a-1c4d-4e8f-9a6b-3d2c1b0a9f88",
                  kind: "movie",
                  section: "movies/tv",
                  root: "/media/movies-4k",
                  path: "/media/movies-4k/Movies/TV",
                  available: true,
                  freeBytes: 500_000_000_000,
                  totalBytes: 1_000_000_000_000,
                },
              ],
              protected: false,
              balanced: false,
              available: true,
              count: 0,
              scannedAt: null,
            },
          ],
        },
      });
    },
  );
  await mockAcquisitionIntegrations(page);
  let requested: Record<string, unknown> | null = null;
  let monitor: Record<string, unknown> | null = null;
  const requestId = "1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9";
  await page.route("**/api/v1/requests/from-provider", async (route) => {
    requested = route.request().postDataJSON();
    await route.fulfill({ status: 202, json: { id: "op" } });
  });
  await page.route("**/api/v1/jobs/op", (route) =>
    route.fulfill({
      json: {
        id: "op",
        operation: "request",
        status: "completed",
        result: { type: "request", request: { id: requestId, status: "monitoring" } },
        error: null,
        expiresAt: new Date(Date.now() + 60000).toISOString(),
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
  await expect(dialog.getByRole("combobox", { name: "Save to", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Request and download", exact: true }).click();
  await expect(dialog.getByText("Requested.")).toBeVisible();
  expect(requested).toMatchObject({
    integrationId: integrationId,
    kind: "movie",
    reference: { entity: "movie", id: "2", locale: "en-US" },
    scope: { type: "title" },
  });
  expect(monitor).toMatchObject({ enabled: true, automatic: true });
  await dialog.getByRole("button", { name: "Close", exact: true }).first().click();
  await expect(dialog).toBeHidden();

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

const spotlightTitles = ["First Spotlight", "Second Spotlight", "Third Spotlight"];

async function mockSpotlight(page: Page) {
  await page.route("**/api/v1/featured-titles?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("list") !== "trending" || url.searchParams.get("query"))
      return route.fallback();
    await route.fulfill({
      json: {
        integrationId: integrationId,
        items: spotlightTitles.map((title, index) =>
          movie(index + 21, title, { backdrop: `/backdrop-${index}.jpg` }),
        ),
        nextCursor: null,
      },
    });
  });
  await page.route("**/api/v1/discover/images/**", (route) =>
    route.fulfill({
      json: {
        data_url:
          "data:image/svg+xml;base64," +
          Buffer.from(
            '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="9"><rect width="16" height="9" fill="#345"/></svg>',
          ).toString("base64"),
      },
    }),
  );
}

async function openSpotlight(page: Page) {
  await mockDiscover(page);
  await mockSpotlight(page);
  await signIn(page);
  await page.goto("/discover");
  const spotlight = page.getByRole("region", { name: "Spotlight", exact: true });
  await expect(spotlight.getByRole("heading", { name: "First Spotlight" })).toBeVisible();
  return spotlight;
}

async function expectSlide(spotlight: ReturnType<Page["getByRole"]>, title: string) {
  await expect(spotlight.getByRole("heading", { name: title, exact: true })).toBeVisible();
  for (const other of spotlightTitles.filter((name) => name !== title))
    await expect(spotlight.getByRole("heading", { name: other, exact: true })).toHaveCount(0);
}

test("browses the spotlight by dragging, arrows, keys, and dots", async ({ page }) => {
  const spotlight = await openSpotlight(page);
  const box = (await spotlight.boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.75, box.y + box.height * 0.3);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1)
    await page.mouse.move(box.x + box.width * (0.75 - step * 0.05), box.y + box.height * 0.3);
  await page.mouse.up();
  await expectSlide(spotlight, "Second Spotlight");
  const details = spotlight.getByRole("button", { name: "Details", exact: true });
  const detailsBox = (await details.boundingBox())!;
  await page.mouse.move(detailsBox.x + detailsBox.width / 2, detailsBox.y + detailsBox.height / 2);
  await page.mouse.down();
  for (let step = 1; step <= 8; step += 1)
    await page.mouse.move(
      detailsBox.x + detailsBox.width / 2 + step * 25,
      detailsBox.y + detailsBox.height / 2,
    );
  await page.mouse.up();
  await expectSlide(spotlight, "First Spotlight");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await spotlight.getByRole("button", { name: "Next", exact: true }).click();
  await expectSlide(spotlight, "Second Spotlight");
  await page.keyboard.press("ArrowRight");
  await expectSlide(spotlight, "Third Spotlight");
  await page.keyboard.press("ArrowRight");
  await expectSlide(spotlight, "First Spotlight");
  await spotlight.getByRole("button", { name: "Previous", exact: true }).click();
  await expectSlide(spotlight, "Third Spotlight");
  const dot = spotlight.getByRole("button", { name: "Second Spotlight", exact: true });
  expect((await dot.boundingBox())!.height).toBeGreaterThanOrEqual(40);
  await dot.click();
  await expectSlide(spotlight, "Second Spotlight");
  await expect(dot).toHaveAttribute("aria-pressed", "true");
  await spotlight.getByRole("button", { name: "Details", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Second Spotlight", exact: true })).toBeVisible();
});

test.describe("spotlight on a touch phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test("swipes between titles without arrow buttons", async ({ page }) => {
    const spotlight = await openSpotlight(page);
    await expect(spotlight.getByRole("button", { name: "Next", exact: true })).toBeHidden();
    const box = (await spotlight.boundingBox())!;
    const y = box.y + box.height * 0.35;
    const touch = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number) => {
      await touch.send("Input.dispatchTouchEvent", {
        type: "touchStart",
        touchPoints: [{ x: from, y }],
      });
      for (let step = 1; step <= 8; step += 1)
        await touch.send("Input.dispatchTouchEvent", {
          type: "touchMove",
          touchPoints: [{ x: from + ((to - from) * step) / 8, y }],
        });
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await swipe(box.x + box.width * 0.85, box.x + box.width * 0.2);
    await expectSlide(spotlight, "Second Spotlight");
    await swipe(box.x + box.width * 0.2, box.x + box.width * 0.85);
    await expectSlide(spotlight, "First Spotlight");
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});

test("unlocked Discover offers adult and hentai titles as protected requests", async ({ page }) => {
  await mockDiscover(page);
  const calls: string[] = [];
  await page.route("**/api/v1/featured-titles?**", async (route) => {
    const url = new URL(route.request().url());
    const kind = url.searchParams.get("kind");
    if (kind !== "adult" && kind !== "hentai") return route.fallback();
    calls.push(url.search);
    await route.fulfill({
      json: {
        integrationId: integrationId,
        items: [
          movie(kind === "adult" ? 61 : 62, kind === "adult" ? "Adult Title" : "Hentai Title"),
        ],
        nextCursor: null,
      },
    });
  });
  const protectedLibrary = {
    id: libraryId,
    name: "Private",
    kinds: ["movie"],
    folders: [
      {
        id: "6a1f3c8b-2d4e-4f9a-8b7c-4e3d2c1b0a99",
        kind: "movie",
        section: "movies/adult",
        root: "/media/private",
        path: "/media/private/Movies/Adult",
        available: true,
        freeBytes: 500_000_000_000,
        totalBytes: 1_000_000_000_000,
      },
    ],
    protected: true,
    balanced: false,
    available: true,
    count: 0,
    scannedAt: null,
  };
  await page.route(
    (url) => url.pathname === "/api/v1/libraries",
    (route) =>
      route.request().method() === "GET"
        ? route.fulfill({
            json: {
              nextCursor: null,
              items: [
                {
                  ...protectedLibrary,
                  id: "7b2e4d9c-3e5f-4a0b-9c8d-5f4e3d2c1b0a",
                  name: "Movies",
                  protected: false,
                },
                protectedLibrary,
              ],
            },
          })
        : route.fallback(),
  );
  await mockAcquisitionIntegrations(page);
  let requested: Record<string, unknown> | null = null;
  let monitor: Record<string, unknown> | null = null;
  await page.route("**/api/v1/requests/from-provider", async (route) => {
    requested = route.request().postDataJSON();
    await route.fulfill({ status: 202, json: { id: "op" } });
  });
  await page.route(
    "**/api/v1/requests/2a3b4c5d-6e7f-4809-9a1b-2c3d4e5f6a7b/search-monitor",
    (route) => {
      if (route.request().method() === "GET") return route.fulfill({ json: null });
      monitor = route.request().postDataJSON();
      return route.fulfill({ json: {} });
    },
  );
  await page.route("**/api/v1/jobs/op", (route) =>
    route.fulfill({
      json: {
        id: "op",
        operation: "request",
        status: "completed",
        result: {
          type: "request",
          request: { id: "2a3b4c5d-6e7f-4809-9a1b-2c3d4e5f6a7b", status: "monitoring" },
        },
        error: null,
        expiresAt: new Date(Date.now() + 60000).toISOString(),
      },
    }),
  );
  await signIn(page);
  const identity = await (await page.request.get("/api/v1/me")).json();
  await openScreen(page, "Discover");
  const kinds = page.getByRole("navigation", { name: "Media type", exact: true });
  await expect(kinds.getByRole("button", { name: "Movies", exact: true })).toBeVisible();
  await expect(kinds.getByRole("button", { name: "Adult", exact: true })).toHaveCount(0);
  expect((await page.request.get("/api/v1/featured-titles?kind=adult&list=new")).status()).toBe(
    404,
  );
  const headers = { "X-CSRF-Token": identity.csrf };
  expect(
    (
      await page.request.put("/api/v1/settings/protected-pin", {
        headers,
        data: { pin: "3579" },
      })
    ).status(),
  ).toBe(200);
  expect(
    (
      await page.request.post("/api/v1/protected-libraries/unlock", {
        headers,
        data: { pin: "3579" },
      })
    ).status(),
  ).toBe(200);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload();
  await expect(kinds.getByRole("button", { name: "Hentai", exact: true })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(0);
  await kinds.getByRole("button", { name: "Hentai", exact: true }).click();
  await expect(page.getByRole("region", { name: "Popular", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Coming soon", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Trending", exact: true })).toHaveCount(0);
  await kinds.getByRole("button", { name: "Adult", exact: true }).click();
  const fresh = page.getByRole("region", { name: "New releases", exact: true });
  await expect(fresh.getByText("Adult Title")).toBeVisible();
  for (const list of ["Popular", "Top rated"])
    await expect(page.getByRole("region", { name: list, exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Trending", exact: true })).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Coming soon", exact: true })).toHaveCount(0);
  expect(calls.some((search) => search.includes("kind=adult") && search.includes("list=new"))).toBe(
    true,
  );
  expect(
    calls.some((search) => search.includes("kind=hentai") && search.includes("list=popular")),
  ).toBe(true);
  await fresh.getByRole("button", { name: /Adult Title/ }).click();
  const dialog = page.getByRole("dialog", { name: "Adult Title", exact: true });
  await expect(dialog.getByRole("combobox", { name: "Save to", exact: true })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Request and download", exact: true }).click();
  await expect(dialog.getByText("Requested.")).toBeVisible();
  expect(requested).toMatchObject({
    integrationId: integrationId,
    kind: "movie",
    protected: true,
    reference: { entity: "movie", id: "61" },
  });
  expect(monitor).toMatchObject({ enabled: true, automatic: true });
  expect((await page.request.post("/api/v1/protected-libraries/lock", { headers })).status()).toBe(
    200,
  );
});

test("owned movies offer the missing resolutions as extra versions", async ({ page }) => {
  await page.route("**/api/v1/featured-titles?**", (route) =>
    route.fulfill({
      json: {
        integrationId: integrationId,
        items: [
          movie(21, "Owned Classic", {
            inLibrary: true,
            versions: [{ resolution: 1080, held: true, request: null }],
          }),
        ],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/api/v1/genres?**", (route) =>
    route.fulfill({ json: { items: [], nextCursor: null } }),
  );
  await page.route("**/api/v1/title-details?**", (route) =>
    route.fulfill({
      json: { tagline: null, runtime: 98, status: "Released", genres: [], seasons: [] },
    }),
  );
  await page.route(
    (url) => url.pathname === "/api/v1/libraries",
    async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      await route.fulfill({
        json: {
          nextCursor: null,
          items: [
            {
              id: libraryId,
              name: "Movies",
              kinds: ["movie"],
              folders: [
                {
                  id: "5f0e2b7a-1c4d-4e8f-9a6b-3d2c1b0a9f88",
                  kind: "movie",
                  section: "movies/tv",
                  root: "/media/movies",
                  path: "/media/movies/Movies/TV",
                  available: true,
                  freeBytes: 500_000_000_000,
                  totalBytes: 1_000_000_000_000,
                },
              ],
              protected: false,
              balanced: false,
              available: true,
              count: 1,
              scannedAt: null,
            },
          ],
        },
      });
    },
  );
  await mockAcquisitionIntegrations(page);
  const requested: Record<string, unknown>[] = [];
  let monitor: Record<string, unknown> | null = null;
  const requestId = "2e3d4c5b-6a79-4886-9a5b-b4c3d2e1f0a1";
  await page.route("**/api/v1/requests/from-provider", async (route) => {
    requested.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { id: "version-op" } });
  });
  await page.route("**/api/v1/jobs/version-op", (route) =>
    route.fulfill({
      json: {
        id: "version-op",
        operation: "request",
        status: "completed",
        result: { type: "request", request: { id: requestId, status: "monitoring" } },
        error: null,
        expiresAt: new Date(Date.now() + 60000).toISOString(),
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
  await page
    .getByRole("button", { name: /Owned Classic/ })
    .first()
    .click();
  const dialog = page.getByRole("dialog", { name: "Owned Classic", exact: true });
  const versions = dialog.getByRole("group", { name: "Versions", exact: true });
  await expect(versions.getByText("1080p", { exact: true })).toBeVisible();
  await expect(versions.getByRole("button", { name: "Request in 1080p" })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Request and download" })).toHaveCount(0);
  await versions.getByRole("button", { name: "Request in 4K", exact: true }).click();
  await expect(versions.getByText("4K requested", { exact: true })).toBeVisible();
  await expect(versions.getByRole("button", { name: "Request in 4K" })).toHaveCount(0);
  expect(requested).toEqual([
    expect.objectContaining({
      kind: "movie",
      reference: { entity: "movie", id: "21", locale: "en-US" },
      scope: { type: "title" },
      resolution: 2160,
    }),
  ]);
  expect(monitor).toMatchObject({ enabled: true, automatic: true });
});
