import { expect, openScreen, test, type Page } from "./fixtures";

const integrationId = "2a7d0c4e-5b1f-4e3a-9c8d-7e6f5a4b3c21";
const requestId = "6c1e2d3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f";

const album = (id: string, title: string, artist: string, extra: Record<string, unknown> = {}) => ({
  id,
  entity: "release-group",
  title,
  artists: [artist],
  release_type: "Album",
  release_date: "2026-10-30",
  year: 2026,
  poster: `caa-${id}.jpg`,
  listens: 100,
  in_library: false,
  request: null,
  ...extra,
});

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

test("discover browses music charts and books, and requests an album", async ({ page }) => {
  const music: string[] = [];
  const books: string[] = [];
  const posted: unknown[] = [];
  await page.route("**/api/v1/music/discover?**", async (route) => {
    const url = new URL(route.request().url());
    music.push(url.search);
    const list = url.searchParams.get("list");
    const query = url.searchParams.get("query");
    const items = query
      ? [album("32e804ba-8e1f-3641-95ed-11b62d0c9157", "OK Computer", "Radiohead")]
      : list === "new"
        ? [album("b5fcf65b-f856-4440-bab7-c80ad53c2a46", "Works", "3kuad")]
        : [
            album("21159e3f-172e-43f6-aa7d-8e06a81fea49", "ARIRANG", "BTS", { in_library: true }),
            album("4c87e1ec-5d76-4f74-a683-2177e5f0ddf1", "D-DAY", "Agust D"),
          ];
    await route.fulfill({
      json: { integration_id: integrationId, items, page: 1, next_page: null },
    });
  });
  await page.route("**/api/v1/books/discover?**", async (route) => {
    books.push(new URL(route.request().url()).search);
    await route.fulfill({
      json: {
        integration_id: integrationId,
        provider: "openlibrary",
        items: [
          {
            id: "OL893414W",
            entity: "work",
            title: "Dune",
            authors: ["Frank Herbert"],
            year: 1965,
            poster: null,
            in_library: false,
            request: null,
          },
        ],
        page: 1,
        next_page: null,
      },
    });
  });
  await page.route("**/api/v1/discover/images/**", (route) => route.fulfill({ status: 404 }));
  await page.route("**/api/v1/requests/from-provider", async (route) => {
    posted.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { id: "c4a7e1f2-0b3d-4c5e-8f9a-1b2c3d4e5f61" } });
  });
  await page.route("**/api/v1/provider-operations/*", (route) =>
    route.fulfill({
      json: {
        id: "c4a7e1f2-0b3d-4c5e-8f9a-1b2c3d4e5f61",
        operation: "request",
        state: "ready",
        expires_at: "2030-01-01T00:00:00Z",
        result: { request: { id: requestId, status: "awaiting_approval" } },
      },
    }),
  );

  await signIn(page);
  await openScreen(page, "Discover");
  const kinds = page.getByRole("navigation", { name: "Media type" });
  await kinds.getByRole("button", { name: "Music", exact: true }).click();
  const albums = page.getByRole("list", { name: "Albums" });
  await expect(albums.getByRole("button", { name: "ARIRANG, BTS, In library" })).toBeVisible();
  await expect(albums.getByRole("button", { name: "D-DAY, Agust D" })).toBeVisible();

  await page
    .getByRole("navigation", { name: "Music lists" })
    .getByRole("button", { name: "New releases" })
    .click();
  await expect(albums.getByRole("button", { name: "Works, 3kuad" })).toBeVisible();
  expect(page.url()).toContain("kind=music");
  expect(page.url()).toContain("list=new");

  await page.getByRole("searchbox", { name: "Search MusicBrainz" }).fill("radiohead");
  await expect(albums.getByRole("button", { name: "OK Computer, Radiohead" })).toBeVisible();
  expect(music.some((search) => search.includes("query=radiohead"))).toBe(true);

  await albums.getByRole("button", { name: "OK Computer, Radiohead" }).click();
  const dialog = page.getByRole("dialog", { name: "OK Computer" });
  await dialog.getByRole("button", { name: "Request", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    albums.getByRole("button", { name: "OK Computer, Radiohead, Requested" }),
  ).toBeVisible();
  expect(posted).toEqual([
    {
      integration_id: integrationId,
      reference: {
        entity: "release-group",
        id: "32e804ba-8e1f-3641-95ed-11b62d0c9157",
        locale: "en",
      },
      kind: "music",
      scope: { type: "title" },
      protected: false,
    },
  ]);

  await kinds.getByRole("button", { name: "Books", exact: true }).click();
  await expect(
    page.getByRole("list", { name: "Titles" }).getByRole("button", { name: "Dune, Frank Herbert" }),
  ).toBeVisible();
  expect(books.some((search) => search.includes("category=book"))).toBe(true);
});
