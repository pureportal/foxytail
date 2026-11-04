import { test, expect, openScreen, addCollectionItems, createCollection } from "./fixtures";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import pg from "pg";

test("movie editions, quality versions, chapters, extras, matching and saved works use actual media", async ({
  page,
}) => {
  test.setTimeout(150000);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const root = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "catalog-movies");
  const folder = path.join(root, "Film");
  await mkdir(path.join(folder, "trailers"), { recursive: true });
  await mkdir(path.join(root, "Orphan", "extras"), { recursive: true });
  await writeFile(
    path.join(folder, "movie.nfo"),
    "<movie><title>Catalog Movie</title><year>2025</year><uniqueid type='tmdb'>4242</uniqueid></movie>",
  );
  const source = path.resolve(
    "data",
    process.env.MEDIA_DB_SCHEMA!,
    "movies",
    "Synthetic Movie.mp4",
  );
  for (const file of ["Movie {edition-Director's Cut}.mp4", "trailers/Preview.mp4"])
    await copyFile(source, path.join(folder, file));
  await copyFile(source, path.join(root, "Orphan", "extras", "Lost.mp4"));
  for (const [file, size] of [
    ["Low.mp4", "160:90"],
    ["High.mp4", "854:480"],
  ])
    await promisify(execFile)(
      process.env.MEDIA_FFMPEG ?? "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        source,
        "-map",
        "0:v:0",
        "-map",
        "0:a:0",
        "-map_chapters",
        "0",
        "-vf",
        `scale=${size}`,
        "-c:v",
        "libx264",
        "-preset",
        "ultrafast",
        "-c:a",
        "copy",
        "-movflags",
        "+faststart",
        path.join(folder, file),
      ],
      { windowsHide: true },
    );
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Catalog films", folders: [{ kind: "movie", path: root }] },
  });
  expect(created.status()).toBe(200);
  const library = await created.json();
  try {
    await expect
      .poll(
        async () => {
          const [movies, reviews] = await Promise.all([
            page.request.get(`/api/v1/movies?library_id=${library.id}`),
            page.request.get("/api/v1/movies/reviews"),
          ]);
          expect(movies.status()).toBe(200);
          expect(reviews.status()).toBe(200);
          const data = await movies.json();
          const review = await reviews.json();
          return {
            versions: data.items[0]?.version_count,
            orphan: review.items.some(
              (entry: { item: { library_id: string; title: string } }) =>
                entry.item.library_id === library.id && entry.item.title === "Lost",
            ),
          };
        },
        { timeout: 30000 },
      )
      .toEqual({ versions: 3, orphan: true });
    const movie = (await (await page.request.get(`/api/v1/movies?library_id=${library.id}`)).json())
      .items[0];
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("button", { name: "Movies", exact: true }).click();
    const catalog = page.getByRole("region", { name: "Movie library" });
    await catalog.getByRole("button", { name: "Catalog Movie (2025)", exact: true }).click();
    await expect(catalog.getByRole("combobox", { name: "Edition", exact: true })).toHaveValue(
      (await (await page.request.get(`/api/v1/movies/${movie.id}`)).json()).selected_edition_id,
    );
    await catalog.getByRole("button", { name: "Versions and chapters", exact: true }).click();
    const low = catalog.getByRole("listitem").filter({ has: page.getByText(/Low\.mp4 · 160×90/) });
    await expect(low).toBeVisible();
    await expect(catalog.getByText(/High\.mp4 · 854×480/)).toBeVisible();
    await low.getByText("Chapters", { exact: true }).click();
    const started = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback/sessions") &&
        response.request().method() === "POST",
    );
    await low.getByRole("button", { name: "00:00:06 Ending", exact: true }).click();
    const session = await (await started).json();
    const versions = (await (await page.request.get(`/api/v1/movies/${movie.id}/versions`)).json())
      .items;
    expect(session.file_id).toBe(
      versions.find((version: { filename: string }) => version.filename === "Low.mp4").file_id,
    );
    expect(session.source_fingerprint).toBe(
      versions.find((version: { filename: string }) => version.filename === "Low.mp4").fingerprint,
    );
    const player = page.getByRole("main", { name: "Video player" });
    await expect
      .poll(
        () => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThanOrEqual(6);
    await player.getByRole("button", { name: "Chapters", exact: true }).click();
    await player.getByRole("button", { name: /^Opening/ }).click();
    await expect
      .poll(() => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime))
      .toBeLessThan(5);
    await player.locator("video").evaluate((video: HTMLVideoElement) => {
      video.currentTime = 2;
    });
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(catalog.getByRole("button", { name: "Resume movie", exact: true })).toBeEnabled();
    const resolution = catalog.getByRole("radiogroup", { name: "Resolution", exact: true });
    await expect(resolution.getByRole("radio")).toHaveCount(2);
    await expect(resolution.getByRole("radio", { name: "480p", exact: true })).toBeChecked();
    await resolution.getByRole("radio", { name: "360p", exact: true }).check();
    const resumed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback/sessions") &&
        response.request().method() === "POST",
    );
    await catalog.getByRole("button", { name: "Resume movie", exact: true }).click();
    expect((await (await resumed).json()).file_id).toBe(
      versions.find((version: { filename: string }) => version.filename === "Low.mp4").file_id,
    );
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(catalog.getByRole("button", { name: "Resume movie", exact: true })).toBeEnabled();
    await catalog
      .getByRole("combobox", { name: "Edition", exact: true })
      .selectOption({ label: "Director's Cut" });
    await expect(catalog.getByRole("button", { name: "Play movie", exact: true })).toBeEnabled();
    await expect(catalog.getByText(/Low\.mp4 ·/)).toHaveCount(0);
    await page.reload();
    await nav.getByRole("button", { name: "Movies", exact: true }).click();
    await catalog.getByRole("button", { name: "Catalog Movie (2025)", exact: true }).click();
    await expect(
      catalog.getByRole("combobox", { name: "Edition", exact: true }).locator("option:checked"),
    ).toHaveText("Director's Cut");
    const preview = catalog.getByRole("listitem").filter({ has: page.getByText(/Preview\.mp4 ·/) });
    await preview.getByRole("button", { name: "Play version", exact: true }).click();
    const extraPlayer = page.getByRole("main", { name: "Video player" });
    await expect
      .poll(
        () => extraPlayer.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    await extraPlayer.getByRole("button", { name: "Close player", exact: true }).click();
    await catalog.getByRole("button", { name: "Back to movies" }).click();
    await catalog.getByRole("button", { name: "Manage files", exact: true }).click();
    await catalog.getByRole("button", { name: "Review movie matches" }).click();
    await catalog
      .getByRole("list", { name: "Movie match reviews" })
      .getByRole("listitem")
      .filter({ has: page.getByText("Lost", { exact: true }) })
      .getByRole("button", { name: "Match movie", exact: true })
      .click();
    const match = page.getByRole("form", { name: "Match movie", exact: true });
    await match.getByRole("combobox", { name: "Movie", exact: true }).selectOption(movie.id);
    await match.getByRole("combobox", { name: "Type", exact: true }).selectOption("featurette");
    await match.getByRole("button", { name: "Save movie match" }).click();
    await expect(match).toHaveCount(0);
    expect((await (await page.request.get(`/api/v1/movies/${movie.id}`)).json()).extra_count).toBe(
      2,
    );
    await openScreen(page, "Collections");
    const saved = page.getByRole("region", { name: "Saved library" });
    await createCollection(page, "Movie works", library.id);
    await addCollectionItems(page, ["Catalog Movie (Movie)"]);
    const entry = saved.getByRole("list", { name: "Collection entries" });
    await entry.getByRole("button", { name: "Add to watchlist" }).click();
    await expect(entry.getByRole("button", { name: "Remove from watchlist" })).toBeVisible();
    await entry.getByRole("button", { name: "Catalog Movie", exact: true }).click();
    await expect(
      catalog.getByRole("heading", { name: "Catalog Movie", exact: true }),
    ).toBeVisible();
    await openScreen(page, "Collections");
    await saved.getByRole("button", { name: "Watchlist", exact: true }).click();
    await expect(saved.getByRole("list", { name: "Watchlist entries" })).toContainText(
      "Catalog Movie",
    );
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
