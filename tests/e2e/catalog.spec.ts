import { test, expect } from "./fixtures";
import { mkdir, copyFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

test("catalog paging and indexed multilingual search reach actual media and retain active filters", async ({
  page,
}) => {
  test.setTimeout(180000);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const root = path.resolve("data", schema, "catalog-pages");
  await mkdir(root, { recursive: true });
  const source = path.resolve("data", schema, "movies", "Synthetic Movie.mp4");
  for (let index = 0; index < 55; index++)
    await copyFile(source, path.join(root, `Page Movie ${String(index).padStart(2, "0")}.mp4`));
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/auth/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Paged movies", folders: [{ kind: "movie", path: root }] },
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
    await page.getByRole("button", { name: "Refresh", exact: true }).click();
    await page.getByRole("combobox", { name: "Library", exact: true }).selectOption(library.id);
    await expect(page.locator("article")).toHaveCount(50);
    await page.getByRole("button", { name: "More items", exact: true }).click();
    await expect(page.locator("article")).toHaveCount(55);
    await expect(page.getByRole("button", { name: "More items", exact: true })).toHaveCount(0);
    const last = page.locator("article").last();
    const title = await last.getByRole("heading").innerText();
    await last.getByRole("button", { name: "Play", exact: true }).click();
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
    await page.getByLabel("Search", { exact: true }).fill(title);
    await expect(page.locator("article")).toHaveCount(1);
    let finishFavorite!: () => void;
    const heldFavorite = new Promise<void>((resolve) => {
      finishFavorite = resolve;
    });
    await page.route("**/api/v1/items/*/favorite", async (route) => {
      await heldFavorite;
      await route.continue();
    });
    const savedFavorite = page.waitForResponse(
      (response) => response.url().endsWith("/favorite") && response.request().method() === "PUT",
    );
    const searchResponse = (query: string) =>
      page.waitForResponse((response) => {
        const url = new URL(response.url());
        return url.pathname === "/api/v1/items" && url.searchParams.get("query") === query;
      });
    try {
      await page.locator("article .catalog-card-art").first().hover();
      await page.getByRole("button", { name: `Add ${title} to favorites`, exact: true }).click();
      const searched = searchResponse("No paging result");
      await page.getByLabel("Search", { exact: true }).fill("No paging result");
      expect((await searched).status()).toBe(200);
      await expect(page.locator("article")).toHaveCount(0);
      const refreshed = searchResponse("No paging result");
      finishFavorite();
      expect((await savedFavorite).status()).toBe(204);
      expect((await (await refreshed).json()).items).toEqual([]);
    } finally {
      finishFavorite();
      await page.unroute("**/api/v1/items/*/favorite");
    }
    await expect(page.getByLabel("Search", { exact: true })).toHaveValue("No paging result");
    await expect(page.locator("article")).toHaveCount(0);
    await page.getByLabel("Search", { exact: true }).fill("");
    await page.getByRole("combobox", { name: "View", exact: true }).selectOption("favorites");
    await expect(page.locator("article")).toHaveCount(1);
    await expect(page.locator("article").getByRole("heading")).toHaveText(title);
    await expect(page.getByRole("button", { name: "More items", exact: true })).toHaveCount(0);
    const favorite = await (
      await page.request.get(`/api/v1/items?library_id=${library.id}&favorites=true`)
    ).json();
    const selected = favorite.items[0];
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
      const searched = searchResponse(query);
      await page.getByLabel("Search", { exact: true }).fill(query);
      const result = await searched;
      expect(result.status()).toBe(200);
      expect((await result.json()).items.map((item: { id: string }) => item.id)).toEqual([
        selected.id,
      ]);
      await expect(page.locator("article")).toHaveCount(1);
      await expect(page.locator("article").getByRole("heading")).toHaveText(title);
    }
    const literal = searchResponse("%");
    await page.getByLabel("Search", { exact: true }).fill("%");
    expect((await (await literal).json()).items).toEqual([]);
    await expect(page.locator("article")).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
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
