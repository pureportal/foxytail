import { randomUUID } from "node:crypto";
import { copyFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { sectionFolder } from "../support/library-sections";
import { removeTestLibraries } from "./support/library-cleanup";
import { expect, openScreen, signInAsAdmin, test, type Page } from "./fixtures";

const pageSize = 30;

async function addMovieLibrary(page: Page) {
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const root = path.join(data, `return-${randomUUID()}`);
  const movies = sectionFolder(root, "movie");
  await mkdir(movies, { recursive: true });
  await copyFile(
    path.join(data, "movies", "Synthetic Movie.mp4"),
    path.join(movies, "Return Movie.mp4"),
  );
  const { csrf } = await (await page.request.get("/api/v1/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": csrf },
    data: { name: "Return films", roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(201);
  return (await created.json()).id as string;
}

async function openLongWatchlist(page: Page, library: string) {
  const choices = async () =>
    (
      await (
        await page.request.get(`/api/v1/collections/choices?libraryId=${library}&kind=movie`)
      ).json()
    ).items;
  await expect.poll(async () => (await choices()).length, { timeout: 20000 }).toBe(1);
  const [choice] = await choices();
  await page.route("**/api/v1/watchlist-items?*", async (route) => {
    const start = Number(new URL(route.request().url()).searchParams.get("cursor") ?? 0);
    const items = Array.from({ length: pageSize }, (_, index) => ({
      id: `entry-${start + index}`,
      choice: { ...choice, title: `Saved ${start + index}` },
    }));
    await route.fulfill({
      json: { items, nextCursor: start < pageSize * 2 ? String(start + pageSize) : null },
    });
  });
  await openScreen(page, "Collections");
  await page
    .getByRole("navigation", { name: "Saved views" })
    .getByRole("button", { name: "Watchlist", exact: true })
    .click();
  for (const loaded of ["Saved 30", "Saved 60"]) {
    await page.getByRole("button", { name: "More titles", exact: true }).click();
    await expect(page.getByRole("button", { name: loaded, exact: true })).toBeVisible();
  }
  const last = page.getByRole("button", { name: "Saved 80", exact: true });
  await last.focus();
  return { last, position: () => page.evaluate(() => Math.round(window.scrollY)) };
}

test("returning from a title keeps the place in the list it was opened from", async ({ page }) => {
  await signInAsAdmin(page);
  const library = await addMovieLibrary(page);
  try {
    const { last, position } = await openLongWatchlist(page, library);
    const before = await position();
    expect(before).toBeGreaterThan(500);
    const catalog = page.getByRole("region", { name: "Movie library", exact: true });
    for (const leave of [
      () => page.goBack(),
      () => catalog.getByRole("button", { name: "Back to collections", exact: true }).click(),
      async () => {
        await openScreen(page, "Music");
        await expect(page).toHaveTitle("Music · Foxytail");
        await page.goBack();
        await expect(catalog.getByRole("heading", { level: 1 })).toBeVisible();
        await page.goBack();
      },
    ]) {
      await page.keyboard.press("Enter");
      await expect(catalog.getByRole("heading", { level: 1 })).toBeVisible();
      await leave();
      await expect(last).toBeFocused();
      await expect.poll(position).toBe(before);
      await expect(page).toHaveTitle("Collections · Foxytail");
    }
  } finally {
    await removeTestLibraries([library]);
  }
});
