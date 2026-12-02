import { test, expect, browseLibrary, cardAction, openScreen, playFromCard } from "./fixtures";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { sectionFolder } from "../support/library-sections";

test("movie paging, search and favorites reach actual media and keep multilingual item search", async ({
  page,
}) => {
  test.setTimeout(180000);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const root = path.resolve("data", schema, "catalog-pages");
  const movies = sectionFolder(root, "movie");
  await mkdir(movies, { recursive: true });
  const source = path.resolve("data", schema, "movies", "Synthetic Movie.mp4");
  for (let index = 0; index < 55; index++)
    await copyFile(source, path.join(movies, `Page Movie ${String(index).padStart(2, "0")}.mp4`));
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/auth/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Paged movies", roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(200);
  const library = await created.json();
  try {
    await expect
      .poll(
        async () => {
          const libraries = await (await page.request.get("/api/v1/libraries")).json();
          return libraries.find((entry: { id: string }) => entry.id === library.id)?.count;
        },
        { timeout: 90000 },
      )
      .toBe(55);
    await browseLibrary(page, "Movies", library.id);
    const posters = page.getByRole("list", { name: "Movies", exact: true }).getByRole("listitem");
    await expect(posters).toHaveCount(50);
    await page.locator(".infinite-scroll").scrollIntoViewIfNeeded();
    await expect(posters).toHaveCount(55);
    await expect(page.locator(".infinite-scroll")).toHaveCount(0);
    const lastTitle = await posters.last().locator(".media-poster-title").innerText();
    const search = page.getByRole("searchbox", { name: "Search movies", exact: true });
    await search.fill(lastTitle);
    await expect(posters).toHaveCount(1);
    await expect(posters.locator(".media-poster-title")).toHaveText(lastTitle);
    await playFromCard(page, posters.first());
    const player = page.getByRole("main", { name: "Video player" });
    await expect
      .poll(
        () => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    await expect(page.locator("#root")).toBeHidden();
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    await expect(page.locator("#root")).toBeVisible();
    await expect(search).toHaveValue(lastTitle);
    const recent = page
      .getByRole("region", { name: "Recently added movies", exact: true })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: /^Page Movie \d{2}$/ }) })
      .first();
    await openScreen(page, "Home");
    const title = await recent.locator(".media-poster-title").innerText();
    const savedFavorite = page.waitForResponse(
      (response) => response.url().endsWith("/state") && response.request().method() === "PUT",
    );
    await cardAction(page, recent, "Add to favorites");
    expect((await savedFavorite).status()).toBe(204);
    await browseLibrary(page, "Movies", library.id);
    await page.getByRole("button", { name: "Favorites", exact: true }).click();
    await expect(page.getByRole("button", { name: "Favorites", exact: true })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await expect(posters).toHaveCount(1);
    await expect(posters.locator(".media-poster-title")).toHaveText(title);
    await expect(page.locator(".infinite-scroll")).toHaveCount(0);
    await search.fill("No paging result");
    await expect(posters).toHaveCount(0);
    await expect(page).toHaveURL(/favorites=1/);
    await expect(search).toHaveValue("No paging result");
    await search.fill("%");
    await expect(posters).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    const favorite = await (
      await page.request.get(`/api/v1/items?library_id=${library.id}&favorites=true`)
    ).json();
    const selected = favorite.items[0];
    expect(selected.title).toBe(title);
    const edited = await page.request.patch(`/api/v1/items/${selected.id}`, {
      headers: { "X-CSRF-Token": identity.csrf },
      data: {
        title: selected.title,
        metadata: { ...selected.metadata, aliases: ["Étoile Astrale", "星界旅行"] },
        locked_fields: [],
      },
    });
    expect(edited.status()).toBe(204);
    for (const query of ["astrale ÉTOILE", "星界"]) {
      const result = await page.request.get(
        `/api/v1/items?library_id=${library.id}&query=${encodeURIComponent(query)}`,
      );
      expect(result.status()).toBe(200);
      expect((await result.json()).items.map((item: { id: string }) => item.id)).toEqual([
        selected.id,
      ]);
    }
    const literal = await page.request.get(
      `/api/v1/items?library_id=${library.id}&query=${encodeURIComponent("%")}`,
    );
    expect((await literal.json()).items).toEqual([]);
  } finally {
    const db = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    await db.connect();
    try {
      await db.query(`DELETE FROM "${schema}".jobs WHERE payload->>'library_id'=$1`, [library.id]);
      await db.query(
        `DELETE FROM "${schema}".playback_sessions WHERE file_id IN (SELECT f.id FROM "${schema}".media_files f JOIN "${schema}".items i ON i.id=f.item_id WHERE i.library_id=$1)`,
        [library.id],
      );
      await db.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library.id]);
    } finally {
      await db.end();
    }
  }
});
