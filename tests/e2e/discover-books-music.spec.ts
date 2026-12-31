import { expect, test, type Page } from "./fixtures";
import { discoverDetails } from "./support/discover-details";
import { layoutFixture } from "./support/layout-fixture";
import { containerSectionFolder } from "../support/library-sections";

const integrationId = "2a7d0c4e-5b1f-4e3a-9c8d-7e6f5a4b3c21";
const requestId = "6c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const entry = (
  kind: "book" | "manga" | "music",
  id: string,
  title: string,
  creators: string[],
  extra: Record<string, unknown> = {},
) => ({
  id,
  entity: kind === "music" ? "release-group" : kind === "manga" ? "manga" : "work",
  kind,
  title,
  originalTitle: null,
  creators,
  format: kind === "music" ? "Album" : null,
  year: 1982,
  releaseDate: null,
  overview: null,
  rating: null,
  votes: 0,
  poster: null,
  backdrop: null,
  genres: [],
  originalLanguage: null,
  inLibrary: false,
  request: null,
  ...extra,
});

const folder = (kind: "manga" | "music") => ({
  id: `${kind}-folder`,
  kind,
  section: kind === "manga" ? "books/manga" : "music",
  root: `/media/${kind}`,
  path: containerSectionFolder(`/media/${kind}`, kind),
  available: true,
  freeBytes: null,
  totalBytes: null,
});

async function mockProviders(page: Page) {
  const browsed: URLSearchParams[] = [];
  const posted: unknown[] = [];
  const monitors: unknown[] = [];
  await page.route("**/api/v1/featured-titles?**", async (route) => {
    const search = new URL(route.request().url()).searchParams;
    browsed.push(search);
    const query = search.get("query");
    const items =
      search.get("kind") === "music"
        ? query
          ? [entry("music", "32e804ba-8e1f-3641-95ed-11b62d0c9157", "OK Computer", ["Radiohead"])]
          : search.get("list") === "new"
            ? [entry("music", "b5fcf65b-f856-4440-bab7-c80ad53c2a46", "Works", ["3kuad"])]
            : [
                entry("music", "21159e3f-172e-43f6-aa7d-8e06a81fea49", "ARIRANG", ["BTS"], {
                  inLibrary: true,
                }),
                entry("music", "4c87e1ec-5d76-4f74-a683-2177e5f0ddf1", "D-DAY", ["Agust D"]),
              ]
        : search.get("category") === "manga"
          ? query
            ? [entry("manga", "30664", "Akira", ["Katsuhiro Otomo"])]
            : [
                entry("manga", "30013", "One Piece", ["Eiichiro Oda"]),
                entry("manga", "30664", "Akira", ["Katsuhiro Otomo"]),
              ]
          : [
              entry("book", "OL893414W", "Dune", ["Frank Herbert"], { inLibrary: true }),
              entry("book", "OL17930368W", "Atomic Habits", ["James Clear"]),
            ];
    await route.fulfill({
      json: { integrationId: integrationId, items, nextCursor: null },
    });
  });
  await page.route("**/api/v1/genres?**", (route) =>
    route.fulfill({
      json: {
        items:
          new URL(route.request().url()).searchParams.get("category") === "manga"
            ? [{ id: "Horror", name: "Horror" }]
            : [{ id: "fantasy", name: "Fantasy" }],
        nextCursor: null,
      },
    }),
  );
  await page.route("**/api/v1/title-details?**", (route) =>
    route.fulfill({
      json: discoverDetails(
        integrationId,
        { overview: "Desert planet politics.", genres: ["Science fiction"] },
        { pages: 412, languages: ["en", "de", "ja"] },
      ),
    }),
  );
  await page.route("**/api/v1/discover/images/**", (route) => route.fulfill({ status: 404 }));
  await page.route(
    (url) => url.pathname === "/api/v1/libraries",
    (route) =>
      route.fulfill({
        json: {
          items: (["manga", "music"] as const).map((kind) => ({
            id: `${kind}-library`,
            name: kind,
            kinds: [kind],
            folders: [folder(kind)],
            protected: false,
            available: true,
            balanced: true,
            count: 0,
          })),
          nextCursor: null,
        },
      }),
  );
  await page.route(
    (url) => url.pathname === "/api/v1/integrations",
    (route) =>
      route.fulfill({
        json: {
          items: [{ id: "indexer", kind: "newznab", name: "Indexer", enabled: true }],
          nextCursor: null,
        },
      }),
  );
  await page.route("**/api/v1/requests/from-provider", async (route) => {
    posted.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { id: "c4a7e1f2-0b3d-4c5e-8f9a-1b2c3d4e5f60" } });
  });
  await page.route("**/api/v1/jobs/*", (route) =>
    route.fulfill({
      json: {
        id: "c4a7e1f2-0b3d-4c5e-8f9a-1b2c3d4e5f60",
        operation: "request",
        status: "completed",
        expiresAt: "2030-01-01T00:00:00Z",
        result: { type: "request", request: { id: requestId, status: "monitoring" } },
      },
    }),
  );
  await page.route(`**/api/v1/requests/${requestId}/search-monitor`, async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: null });
    monitors.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });
  return { browsed, posted, monitors };
}

test("finds books and manga from the library and requests a series for download", async ({
  page,
}) => {
  await layoutFixture(page);
  const { browsed, posted, monitors } = await mockProviders(page);
  await page.goto("/books");
  await page.getByRole("button", { name: "Find books", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Discover", level: 1 })).toBeVisible();
  const types = page.getByRole("navigation", { name: "Book types" });
  await expect(types.getByRole("button", { name: "Books", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  const trending = page.getByRole("region", { name: "Trending", exact: true });
  await expect(
    trending.getByRole("button", { name: "Dune, Frank Herbert, In library" }),
  ).toBeVisible();
  for (const list of ["Popular", "New releases", "Top rated"])
    await expect(page.getByRole("region", { name: list, exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Coming soon", exact: true })).toHaveCount(0);

  await trending.getByRole("button", { name: "Dune, Frank Herbert, In library" }).click();
  const owned = page.getByRole("region", { name: "Dune", exact: true });
  await expect(owned.getByText("412 pages", { exact: false })).toBeVisible();
  await expect(owned.getByText("Science fiction")).toBeVisible();
  await expect(owned.getByRole("button", { name: "Open in library", exact: true })).toBeVisible();
  await owned.getByRole("button", { name: "Back", exact: true }).click();

  await types.getByRole("button", { name: "Manga", exact: true }).click();
  await expect(
    page
      .getByRole("region", { name: "Trending", exact: true })
      .getByRole("button", { name: "One Piece, Eiichiro Oda" }),
  ).toBeVisible();
  await expect(page.getByRole("region", { name: "Coming soon", exact: true })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search manga" }).fill("akira");
  await expect(page.getByRole("heading", { name: "Search results", level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "Akira, Katsuhiro Otomo" }).click();
  expect(
    browsed.some((search) => search.get("category") === "manga" && search.get("query") === "akira"),
  ).toBe(true);
  const title = page.getByRole("region", { name: "Akira", exact: true });
  const languages = title.getByRole("group", { name: "Languages" });
  await expect(languages.getByRole("checkbox", { name: "English" })).toBeChecked();
  await languages.getByRole("checkbox", { name: "German" }).check();
  await title.getByRole("button", { name: "Request and download", exact: true }).click();
  await expect(title.getByRole("button", { name: "View request", exact: true })).toBeVisible();
  expect(posted).toEqual([
    {
      integrationId: integrationId,
      reference: { entity: "manga", id: "30664", locale: "en" },
      kind: "manga",
      resolution: null,
      scope: { type: "title" },
      protected: false,
      languages: ["en", "de"],
    },
  ]);
  expect(monitors).toHaveLength(1);
  expect(monitors[0]).toMatchObject({ enabled: true, automatic: true });
});

test("browses music lists and requests an album", async ({ page }) => {
  await layoutFixture(page);
  const { browsed, posted } = await mockProviders(page);
  await page.goto("/discover?kind=music");
  const trending = page.getByRole("region", { name: "Trending this week", exact: true });
  await expect(trending.getByRole("button", { name: "ARIRANG, BTS, In library" })).toBeVisible();
  await expect(trending.getByRole("button", { name: "D-DAY, Agust D" })).toBeVisible();
  for (const list of ["Popular this year", "Coming soon", "All-time favorites"])
    await expect(page.getByRole("region", { name: list, exact: true })).toBeVisible();

  await page
    .getByRole("region", { name: "New releases", exact: true })
    .getByRole("button", { name: "See all", exact: true })
    .click();
  await expect(page.getByRole("heading", { name: "New releases", level: 2 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Works, 3kuad" })).toBeVisible();
  expect(page.url()).toContain("kind=music");
  expect(page.url()).toContain("list=new");

  await page.getByRole("searchbox", { name: "Search music" }).fill("radiohead");
  await expect(page.getByRole("heading", { name: "Search results", level: 2 })).toBeVisible();
  await page.getByRole("button", { name: "OK Computer, Radiohead" }).click();
  expect(browsed.some((search) => search.get("query") === "radiohead")).toBe(true);
  expect(browsed.every((search) => !search.has("genre") && !search.has("sort"))).toBe(true);
  const title = page.getByRole("region", { name: "OK Computer", exact: true });
  await title.getByRole("button", { name: "Request and download", exact: true }).click();
  await expect(title.getByRole("button", { name: "View request", exact: true })).toBeVisible();
  expect(posted).toEqual([
    {
      integrationId: integrationId,
      reference: {
        entity: "release-group",
        id: "32e804ba-8e1f-3641-95ed-11b62d0c9157",
        locale: "en",
      },
      kind: "music",
      resolution: null,
      scope: { type: "title" },
      protected: false,
      languages: [],
    },
  ]);
});
