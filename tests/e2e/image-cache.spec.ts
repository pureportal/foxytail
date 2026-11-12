import { test, expect } from "./fixtures";
import { designFixture } from "./support/design-fixture";

test("artwork is kept in the browser and reused after a reload", async ({ page }) => {
  const unhandled = await designFixture(page);
  const artwork: string[] = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname.startsWith("/api/v1/artwork/")) artwork.push(request.url());
  });
  await page.goto("/movies");
  const image = page.locator(".media-poster .artwork img").first();
  await expect(image).toBeVisible();
  await expect.poll(() => artwork.length).toBeGreaterThan(0);
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<number>((resolve) => {
            const opening = indexedDB.open("foxytail-images");
            opening.onsuccess = () => {
              const count = opening.result.transaction("images").objectStore("images").count();
              count.onsuccess = () => resolve(count.result);
            };
          }),
      ),
    )
    .toBeGreaterThan(0);
  artwork.length = 0;
  await page.reload();
  await expect(page.locator(".media-poster .artwork img").first()).toBeVisible();
  expect(artwork).toEqual([]);
  expect(unhandled).toEqual([]);
});

test("Settings show artwork updates and change the interval", async ({ page }) => {
  const unhandled = await designFixture(page);
  const saved: unknown[] = [];
  await page.route("**/api/v1/server/artwork-refresh", async (route) => {
    if (route.request().method() !== "PUT") return route.fallback();
    saved.push(route.request().postDataJSON());
    await route.fulfill({
      json: { policy: { interval_days: 7, revision: 2 }, refreshing: 12, due: 5, kept: 1 },
    });
  });
  await page.goto("/settings/metadata");
  const section = page.getByRole("region", { name: "Artwork updates" });
  await expect(section.getByText("Due for update")).toBeVisible();
  await section.getByRole("combobox", { name: "Update provider artwork" }).selectOption("7");
  await expect(section.getByRole("combobox", { name: "Update provider artwork" })).toHaveValue("7");
  expect(saved).toEqual([{ interval_days: 7, revision: 1 }]);
  expect(unhandled).toEqual([]);
});
