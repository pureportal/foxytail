import { expect, test, type Page } from "./fixtures";
import { layoutFixture } from "./support/layout-fixture";

const integrationId = "2a7d0c4e-5b1f-4e3a-9c8d-7e6f5a4b3c21";

const item = (search: URLSearchParams) => ({
  id: `${search.get("kind")}-${search.get("category") ?? ""}-${search.get("list") ?? "results"}`,
  entity: "movie",
  kind: search.get("category") ?? search.get("kind"),
  title: `${search.get("category") ?? search.get("kind")} ${search.get("list") ?? "results"}`,
  originalTitle: null,
  creators: ["Creator"],
  format: null,
  year: 2026,
  releaseDate: "2026-05-01",
  overview: null,
  rating: null,
  votes: 0,
  poster: null,
  backdrop: null,
  genres: [],
  originalLanguage: "en",
  inLibrary: false,
  request: null,
});

async function mockDiscover(page: Page, hold?: (search: URLSearchParams) => Promise<boolean>) {
  const browsed: URLSearchParams[] = [];
  await page.route("**/api/v1/discover/images/**", (route) => route.fulfill({ status: 404 }));
  await page.route("**/api/v1/genres?**", (route) =>
    route.fulfill({ json: { items: [{ id: "18", name: "Drama" }], nextCursor: null } }),
  );
  await page.route("**/api/v1/featured-titles?**", async (route) => {
    const search = new URL(route.request().url()).searchParams;
    browsed.push(search);
    if (hold && (await hold(search))) {
      await route.fulfill({ status: 409, json: { code: "book_provider_required" } });
      return;
    }
    await route.fulfill({
      json: { integrationId: integrationId, items: [item(search)], nextCursor: null },
    });
  });
  return browsed;
}

test("book types keep their own titles when a slower type finishes later", async ({ page }) => {
  await layoutFixture(page);
  let releaseManga!: () => void;
  const mangaHeld = new Promise<void>((resolve) => (releaseManga = resolve));
  await mockDiscover(page, async (search) => {
    if (search.get("category") !== "manga") return false;
    await mangaHeld;
    return true;
  });
  await page.goto("/discover?kind=books");
  const types = page.getByRole("navigation", { name: "Book types" });
  await expect(page.getByRole("button", { name: "book trending, Creator" })).toBeVisible();
  const manga = page.waitForResponse((response) => response.url().includes("category=manga"));
  await types.getByRole("button", { name: "Manga", exact: true }).click();
  await types.getByRole("button", { name: "Comics", exact: true }).click();
  await expect(page.getByRole("button", { name: "comic trending, Creator" })).toBeVisible();
  releaseManga();
  await manga;
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
  await expect(page.getByRole("button", { name: "comic trending, Creator" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "AniList isn't set up" })).toHaveCount(0);
});

test("switching media types keeps the list and drops filters a provider lacks", async ({
  page,
}) => {
  await layoutFixture(page);
  const browsed = await mockDiscover(page);
  await page.goto("/discover?kind=series&list=new&language=de&genre=18");
  await expect(page.getByRole("heading", { name: "New releases", exact: true })).toBeVisible();
  const kinds = page.getByRole("navigation", { name: "Media type" });
  const categories = page.getByRole("navigation", { name: "Category" });
  await categories.getByRole("button", { name: "Anime", exact: true }).click();
  await expect.poll(() => browsed.at(-1)?.get("kind")).toBe("anime");
  expect(browsed.at(-1)?.get("language")).toBeNull();
  await expect(kinds.getByRole("button", { name: "Series", exact: true })).toHaveAttribute(
    "aria-current",
    "page",
  );
  await kinds.getByRole("button", { name: "Movies", exact: true }).click();
  await categories.getByRole("button", { name: "Anime", exact: true }).click();
  await expect.poll(() => browsed.at(-1)?.get("kind")).toBe("anime_movie");
  await kinds.getByRole("button", { name: "Music", exact: true }).click();
  await expect.poll(() => browsed.at(-1)?.get("kind")).toBe("music");
  expect(browsed.at(-1)?.get("list")).toBe("new");
  await expect(page.getByRole("button", { name: "music new, Creator" })).toBeVisible();
  await kinds.getByRole("button", { name: "Books", exact: true }).click();
  await expect(page.getByRole("button", { name: "book new, Creator" })).toBeVisible();
  await page.locator("button.discover-back").click();
  await expect(page.getByRole("region", { name: "Top rated", exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Coming soon", exact: true })).toHaveCount(0);
});
