import { expect, test, type Page, enterCredentials } from "./fixtures";

const integrationId = "18d277f9-f095-4ca3-a92e-deca44446e19";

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
  genres: [],
  originalLanguage: "es",
  inLibrary: false,
  request: null,
  libraryLanguages: [],
  versions: [],
  ...extra,
});

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

async function mockDiscover(page: Page) {
  const searches: URLSearchParams[] = [];
  await page.route("**/api/v1/featured-titles?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("query")) searches.push(url.searchParams);
    const series = url.searchParams.get("kind") === "series";
    const items = !url.searchParams.get("query")
      ? []
      : series
        ? [movie(3, "Perfekte Serie", { entity: "tv", kind: "series" })]
        : [movie(1, "Perfekte Lügner"), movie(2, "Perfect Owned", { inLibrary: true })];
    await route.fulfill({
      json: { integrationId: integrationId, items, page: 1, total_pages: 1 },
    });
  });
  await page.route("**/api/v1/title-details?**", (route) =>
    route.fulfill({
      json: { tagline: null, runtime: 98, status: "Released", genres: [], seasons: [] },
    }),
  );
  return searches;
}

test("command palette offers unowned titles and returns focus after the request dialog", async ({
  page,
}) => {
  const searches = await mockDiscover(page);
  await signIn(page);

  const trigger = page.getByRole("button", { name: "Search titles and pages", exact: true });
  await trigger.click();
  const palette = page.getByRole("dialog", { name: "Search" });
  await palette.getByRole("combobox").fill("perfekte lü");
  const unowned = palette.getByRole("group", { name: "Not in library" });
  await expect(unowned.getByRole("option", { name: /Perfekte Lügner Movie/ })).toBeVisible();
  await expect(unowned.getByRole("option", { name: /Perfekte Serie Series/ })).toBeVisible();
  await expect(unowned.getByRole("option", { name: /Perfect Owned/ })).toHaveCount(0);
  expect(searches.at(-1)?.get("locales")).toBeTruthy();

  await unowned.getByRole("option", { name: /Perfekte Lügner/ }).click();
  await expect(palette).toHaveCount(0);
  const details = page.getByRole("dialog", { name: "Perfekte Lügner" });
  await expect(details).toBeVisible();
  await details.getByRole("button", { name: "Close", exact: true }).click();
  await expect(details).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("discover search keeps spaces typed during the search delay", async ({ page }) => {
  const searches = await mockDiscover(page);
  await signIn(page);
  await page.goto("/discover");
  const search = page.getByRole("searchbox", { name: "Search titles" });
  await search.pressSequentially("perfect ");
  await expect.poll(() => searches.at(-1)?.get("query")).toBe("perfect");
  await expect(search).toHaveValue("perfect ");
  await search.pressSequentially("liars");
  await expect.poll(() => searches.at(-1)?.get("query")).toBe("perfect liars");
  await expect(search).toHaveValue("perfect liars");
});
