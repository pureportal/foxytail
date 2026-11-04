import { expect, test, type Page } from "./fixtures";

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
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
            library_id: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d",
            title: "The Glass Harbor",
            year: 2024,
            external_ids: {},
            protected: false,
            edition_count: 1,
            version_count: 1,
            available_count: 1,
            watched: false,
            genres: [],
            artwork: null,
          },
        ],
        next_cursor: null,
      },
    });
  });
  await page.route("**/api/v1/television/series?**", async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("query") !== "harbor") return route.fallback();
    await route.fulfill({ json: { items: [], next_cursor: null } });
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
