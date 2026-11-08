import path from "node:path";
import { expect, openScreen, test, type Page } from "./fixtures";

const integrationId = "18d277f9-f095-4ca3-a92e-deca44446e19";
const libraryId = "8c2d5a4e-6c1b-4f0e-9d37-2f1ad9b0c444";
const downloaderId = "9b1c7a2e-5d43-4a7f-8e21-3c4bd8a1e555";
const indexerId = "7a3e1f5d-2c64-4b8a-9f10-4d5ce9b2f666";
const requestId = "2b4d6f80-1a3c-4e5f-8a9b-0c1d2e3f4a77";

const title = (
  id: string,
  name: string,
  authors: string[],
  extra: Record<string, unknown> = {},
) => ({
  id,
  entity: id.startsWith("OL") ? "work" : "manga",
  title: name,
  authors,
  year: 1982,
  poster: null,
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

test("finds trending books and manga and requests a series for automatic download", async ({
  page,
}) => {
  const discovered: string[] = [];
  const posted: unknown[] = [];
  const monitors: unknown[] = [];
  await page.route("**/api/v1/books/discover?**", async (route) => {
    const url = new URL(route.request().url());
    discovered.push(url.search);
    const category = url.searchParams.get("category");
    const query = url.searchParams.get("query");
    const items =
      category === "manga"
        ? query
          ? [title("30664", "Akira", ["Katsuhiro Otomo"])]
          : [
              title("30013", "One Piece", ["Eiichiro Oda"]),
              title("30664", "Akira", ["Katsuhiro Otomo"]),
            ]
        : [
            title("OL893414W", "Dune", ["Frank Herbert"], { in_library: true }),
            title("OL17930368W", "Atomic Habits", ["James Clear"]),
          ];
    await route.fulfill({
      json: {
        integration_id: integrationId,
        provider: category === "manga" ? "anilist" : "openlibrary",
        items,
        page: 1,
        next_page: null,
      },
    });
  });
  await page.route("**/api/v1/libraries", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      json: [
        {
          id: libraryId,
          name: "Manga shelf",
          kinds: ["manga"],
          folders: [
            {
              id: "5f0e2b7a-1c4d-4e8f-9a6b-3d2c1b0a9f99",
              kind: "manga",
              path: "/media/manga",
              available: true,
              free_bytes: null,
              total_bytes: null,
            },
          ],
          managed: true,
          protected: false,
          available: true,
          scanned_at: null,
          decision_profile_id: null,
        },
      ],
    });
  });
  await page.route("**/api/v1/integrations", async (route) => {
    if (route.request().method() !== "GET") return route.fallback();
    await route.fulfill({
      json: [
        { id: indexerId, kind: "newznab", name: "Indexer", enabled: true, can_import: false },
        { id: downloaderId, kind: "sabnzbd", name: "SABnzbd", enabled: true, can_import: true },
      ],
    });
  });
  await page.route("**/api/v1/requests/from-provider", async (route) => {
    posted.push(route.request().postDataJSON());
    await route.fulfill({ status: 202, json: { id: "c4a7e1f2-0b3d-4c5e-8f9a-1b2c3d4e5f60" } });
  });
  await page.route("**/api/v1/provider-operations/*", (route) =>
    route.fulfill({
      json: {
        id: "c4a7e1f2-0b3d-4c5e-8f9a-1b2c3d4e5f60",
        operation: "request",
        state: "ready",
        expires_at: "2030-01-01T00:00:00Z",
        result: { request: { id: requestId, status: "monitoring" } },
      },
    }),
  );
  await page.route(`**/api/v1/requests/${requestId}/search-monitor`, async (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: null });
    monitors.push(route.request().postDataJSON());
    await route.fulfill({ json: {} });
  });

  await signIn(page);
  await openScreen(page, "Books");
  await page.getByRole("button", { name: "Find books", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Find books", level: 1 })).toBeVisible();
  const titles = page.getByRole("list", { name: "Titles" });
  await expect(
    titles.getByRole("button", { name: "Dune, Frank Herbert, In library" }),
  ).toBeVisible();
  await expect(titles.getByRole("button", { name: "Atomic Habits, James Clear" })).toBeVisible();
  await page.screenshot({ path: path.join("test-results", "books", "find-books.png") });

  await titles.getByRole("button", { name: "Dune, Frank Herbert, In library" }).click();
  const owned = page.getByRole("dialog", { name: "Dune" });
  await expect(owned.getByRole("button", { name: "Open in library", exact: true })).toBeVisible();
  await owned.getByRole("button", { name: "Close", exact: true }).click();

  await page
    .getByRole("navigation", { name: "Book types" })
    .getByRole("button", { name: "Manga" })
    .click();
  await expect(titles.getByRole("button", { name: "One Piece, Eiichiro Oda" })).toBeVisible();
  await page.getByRole("searchbox", { name: "Search AniList" }).fill("akira");
  await expect(titles.getByRole("listitem")).toHaveCount(1);
  expect(
    discovered.some(
      (search) => search.includes("category=manga") && search.includes("query=akira"),
    ),
  ).toBe(true);
  await titles.getByRole("button", { name: "Akira, Katsuhiro Otomo" }).click();
  const dialog = page.getByRole("dialog", { name: "Akira" });
  await page.screenshot({ path: path.join("test-results", "books", "request-manga.png") });
  await dialog.getByRole("button", { name: "Request and download", exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(
    titles.getByRole("button", { name: "Akira, Katsuhiro Otomo, Requested" }),
  ).toBeVisible();
  expect(posted).toEqual([
    {
      integration_id: integrationId,
      reference: { entity: "manga", id: "30664", locale: "en" },
      kind: "manga",
      scope: { type: "title" },
      protected: false,
    },
  ]);
  expect(monitors).toHaveLength(1);
  expect(monitors[0]).toMatchObject({
    indexer_id: indexerId,
    enabled: true,
    automatic: { downloader_id: downloaderId, library_id: libraryId },
  });
  await page.getByRole("button", { name: "Back to books", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Books", level: 1 })).toBeVisible();
});
