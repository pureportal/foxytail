import { test, expect, openScreen, openSettingsPage } from "./fixtures";
import { copyFile, mkdir, readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";

test("a file dropped on a movie page is uploaded and filed as another version", async ({
  page,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid upload test schema");
  const data = path.resolve("data", schema);
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const [disk] = await (await page.request.get("/api/v1/storage/disks")).json();
    const libraryFolder = `standard-${randomUUID()}`;
    const root = path.join(disk.path, libraryFolder);
    const created = await page.request.post("/api/v1/libraries/standard", {
      headers,
      data: { name: "Uploads", roots: [{ disk: disk.path, folder: libraryFolder }] },
    });
    expect(created.status()).toBe(200);
    const { id: library } = await created.json();
    const folder = path.join(root, "Movies", "TV", "Upload Target (2024) [tmdbid=424242]");
    await mkdir(folder, { recursive: true });
    await copyFile(
      path.join(data, "movies", "Synthetic Movie.mp4"),
      path.join(folder, "Upload Target (2024) [tmdbid=424242].mp4"),
    );
    expect(
      (await page.request.post(`/api/v1/libraries/${library}/scan`, { headers })).status(),
    ).toBe(200);
    const movie = async () =>
      (
        await database.query(
          `SELECT w.id FROM "${schema}".movie_works w WHERE w.library_id=$1 AND w.title='Upload Target'`,
          [library],
        )
      ).rows[0]?.id as string | undefined;
    await expect.poll(movie, { timeout: 60000 }).toBeTruthy();
    const movieId = (await movie())!;

    await openScreen(page, "Settings");
    await openSettingsPage(page, "Libraries");
    const card = page.getByRole("listitem").filter({
      has: page.getByRole("heading", { name: "Uploads", exact: true }),
    });
    await expect(card.getByText("Movies › Anime", { exact: true })).toBeVisible();
    await expect(card.getByText("Books › Books", { exact: true })).toBeVisible();

    await database.query(`UPDATE "${schema}".sessions SET settings_until=NULL WHERE id=$1`, [
      identity.session_id,
    ]);
    const locked = await page.request.post("/api/v1/uploads", {
      headers,
      data: { name: "Locked.mp4", size: 1, target: { type: "movie", movie_id: movieId } },
    });
    expect(locked.status()).toBe(403);
    expect((await locked.json()).error).toBe("approval_required");
    await page.goto(`/movies/${movieId}`);
    await expect(page.getByRole("heading", { name: "Upload Target", level: 1 })).toBeVisible();
    const bytes = (await readFile(path.join(data, "movies", "Synthetic Movie.mp4"))).toString(
      "base64",
    );
    const transfer = await page.evaluateHandle((encoded) => {
      const binary = atob(encoded);
      const buffer = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index++) buffer[index] = binary.charCodeAt(index);
      const dataTransfer = new DataTransfer();
      dataTransfer.items.add(
        new File([buffer], "Upload.Target.2024.WEB-DL.mp4", { type: "video/mp4" }),
      );
      return dataTransfer;
    }, bytes);
    await page.dispatchEvent("body", "dragenter", { dataTransfer: transfer });
    await expect(page.getByText("Add to Upload Target", { exact: true })).toBeVisible();
    await page.dispatchEvent("body", "drop", { dataTransfer: transfer });
    await expect(page.getByText("Add to Upload Target", { exact: true })).toBeHidden();
    const tray = page.getByRole("complementary", { name: "Uploads", exact: true });
    const approval = page.getByRole("dialog", { name: "Upload", exact: true });
    await approval.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await expect(tray).toHaveCount(0);
    await approval.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(approval).toHaveCount(0);
    await expect(tray.getByText("Upload.Target.2024.WEB-DL.mp4", { exact: true })).toBeVisible();
    await expect(tray.getByRole("status")).toHaveText("Added", { timeout: 90000 });
    const versions = await database.query(
      `SELECT count(*)::integer AS count FROM "${schema}".movie_items WHERE movie_id=$1`,
      [movieId],
    );
    expect(versions.rows[0].count).toBe(2);
    const names = await readdir(folder);
    expect(names.some((name) => name.includes("WEBDL-320x180"))).toBe(true);
    await tray.getByRole("button", { name: "Dismiss Upload.Target.2024.WEB-DL.mp4" }).click();
    await expect(tray).toHaveCount(0);

    await page.route("**/api/v1/discover?*", (route) =>
      route.fulfill({
        json: {
          page: 1,
          next_page: null,
          items: [
            {
              entity: "movie",
              id: "603",
              kind: "movie",
              title: "The Matrix",
              creators: [],
              year: 1999,
              genres: [],
              votes: 1,
            },
          ],
        },
      }),
    );
    await page.getByRole("button", { name: "Upload", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Upload", exact: true });
    await dialog.getByRole("button", { name: "Movie", exact: true }).click();
    await dialog.getByRole("searchbox", { name: "Title", exact: true }).fill("Matrix");
    await dialog.getByRole("button", { name: /The Matrix/ }).click();
    await expect(dialog.getByText("The Matrix (1999)", { exact: true })).toBeVisible();
    await expect(dialog.getByRole("button", { name: "Choose files", exact: true })).toBeVisible();
  } finally {
    await database.end();
  }
});
