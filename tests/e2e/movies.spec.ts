import { test, expect, openScreen, addCollectionItems, createCollection } from "./fixtures";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";
import pg from "pg";
import { sectionFolder } from "../support/library-sections";

test("movie editions, quality versions, chapters, extras, matching and saved works use actual media", async ({
  page,
}) => {
  test.setTimeout(150000);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const database = {
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  };
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const libraryRoot = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "catalog-movies");
  const root = sectionFolder(libraryRoot, "movie");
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
    data: { name: "Catalog films", roots: [{ folder: libraryRoot }] },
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
    const details = new pg.Client(database);
    await details.connect();
    try {
      await expect
        .poll(
          async () =>
            (
              await details.query(`SELECT state FROM "${schema}".jobs WHERE idempotency_key=$1`, [
                `title-details:${library.id}`,
              ])
            ).rows[0]?.state,
          { timeout: 30000 },
        )
        .toMatch(/^(done|failed)$/);
      await details.query(
        `INSERT INTO "${schema}".title_details(provider,entity,provider_id,details) VALUES('tmdb','movie','4242',$1) ON CONFLICT (provider,entity,provider_id) DO UPDATE SET details=excluded.details`,
        [
          JSON.stringify({
            overview: "Provider overview.",
            tagline: "Provider tagline.",
            genres: ["Drama"],
            keywords: ["fixture tag"],
            runtime: 95,
            certification: "PG-13",
            rating: 7.4,
            votes: 12,
            studios: ["Fixture Studio"],
            cast: [{ name: "Ada Actor", role: "Lead", profile: null }],
            crew: [{ name: "Dora Director", role: "Director", profile: null }],
          }),
        ],
      );
    } finally {
      await details.end();
    }
    expect(
      (await (await page.request.get(`/api/v1/movies/facets?library_id=${library.id}`)).json())
        .genres,
    ).toEqual(["Drama"]);
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.getByRole("button", { name: "Movies", exact: true }).click();
    const catalog = page.getByRole("region", { name: "Movie library" });
    await catalog.getByRole("button", { name: "Catalog Movie (2025)", exact: true }).click();
    await expect(catalog.getByText("Provider tagline.", { exact: true })).toBeVisible();
    await expect(catalog.getByText("Provider overview.", { exact: true })).toBeVisible();
    await expect(catalog.getByText("PG-13", { exact: true })).toBeVisible();
    await expect(catalog.getByText("1h 35m", { exact: true })).toBeVisible();
    await expect(catalog.getByText("Dora Director", { exact: true })).toBeVisible();
    const cast = catalog.getByRole("region", { name: "Cast", exact: true });
    await expect(cast.getByText("Ada Actor", { exact: true })).toBeVisible();
    await expect(cast.getByText("Lead", { exact: true })).toBeVisible();
    const about = catalog.getByRole("region", { name: "About", exact: true });
    await expect(about.getByText("Fixture Studio", { exact: true })).toBeVisible();
    await expect(
      about.getByRole("list", { name: "Tags", exact: true }).getByText("fixture tag"),
    ).toBeVisible();
    const detailUrl = page.url();
    await about.getByRole("button", { name: "fixture tag", exact: true }).focus();
    await page.keyboard.press("Enter");
    await expect(page).toHaveURL(/\/movies\?tag=fixture\+tag$/);
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
    await expect(catalog.getByRole("button", { name: "Remove tag fixture tag" })).toBeVisible();
    await expect(
      catalog.getByRole("list", { name: "Movies", exact: true }).getByRole("listitem"),
    ).toHaveCount(1);
    await page.reload();
    await expect(catalog.getByRole("button", { name: "Remove tag fixture tag" })).toBeVisible();
    await catalog.getByRole("button", { name: "Remove tag fixture tag" }).click();
    await expect(page).toHaveURL(/\/movies$/);
    await catalog.getByLabel("Search movies", { exact: true }).fill("fixture tag");
    await expect(page).toHaveURL(/\/movies\?q=fixture\+tag$/);
    await expect(
      catalog.getByRole("list", { name: "Movies", exact: true }).getByRole("listitem"),
    ).toHaveCount(1);
    await page.goBack();
    await expect(page).toHaveURL(detailUrl);
    await expect(
      catalog.getByRole("heading", { name: "Catalog Movie", exact: true }),
    ).toBeVisible();
    await expect(catalog.getByRole("combobox", { name: "Edition", exact: true })).toHaveValue(
      (await (await page.request.get(`/api/v1/movies/${movie.id}`)).json()).selected_edition_id,
    );
    const versionList = catalog.getByRole("region", { name: "Versions", exact: true });
    const low = versionList
      .getByRole("listitem")
      .filter({ has: page.getByText("Low.mp4", { exact: true }) });
    await expect(low).toBeVisible();
    await expect(low.getByText("360p", { exact: true })).toBeVisible();
    const high = versionList
      .getByRole("listitem")
      .filter({ has: page.getByText("High.mp4", { exact: true }) });
    await expect(high.getByText("480p", { exact: true })).toBeVisible();
    await expect(high.getByText("H.264", { exact: true })).toBeVisible();
    await low.getByText("2 chapters", { exact: true }).click();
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
    await expect(catalog.getByText(/^Ends at \d/)).toBeVisible();
    await expect(catalog.getByText("Low.mp4", { exact: true })).toHaveCount(0);
    await page.reload();
    await nav.getByRole("button", { name: "Movies", exact: true }).click();
    await catalog.getByRole("button", { name: "Catalog Movie (2025)", exact: true }).click();
    await expect(
      catalog.getByRole("combobox", { name: "Edition", exact: true }).locator("option:checked"),
    ).toHaveText("Director's Cut");
    await catalog
      .getByRole("region", { name: "Extras", exact: true })
      .getByRole("button", { name: "Play Preview.mp4", exact: true })
      .click();
    const extraPlayer = page.getByRole("main", { name: "Video player" });
    await expect
      .poll(
        () => extraPlayer.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0);
    await extraPlayer.getByRole("button", { name: "Close player", exact: true }).click();
    await catalog.getByRole("button", { name: "Back to movies" }).click();
    await catalog.getByRole("button", { name: "Manage", exact: true }).click();
    await page.getByRole("menuitem", { name: "Review movie matches", exact: true }).click();
    const reviews = page.getByRole("dialog", { name: "Review movie matches", exact: true });
    await reviews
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
    await reviews.getByRole("button", { name: "Close", exact: true }).click();
    await expect(reviews).toHaveCount(0);
    expect((await (await page.request.get(`/api/v1/movies/${movie.id}`)).json()).extra_count).toBe(
      2,
    );
    await openScreen(page, "Collections");
    const saved = page.getByRole("region", { name: "Saved library" });
    await createCollection(page, "Movie works", library.id);
    await addCollectionItems(page, ["Catalog Movie (2025)"]);
    const entry = saved.getByRole("list", { name: "Collection entries" });
    await entry.getByRole("button", { name: "More for Catalog Movie", exact: true }).click();
    await page.getByRole("menuitem", { name: "Add to watchlist", exact: true }).click();
    await entry.getByRole("button", { name: "More for Catalog Movie", exact: true }).click();
    await expect(
      page.getByRole("menuitem", { name: "Remove from watchlist", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await entry.getByRole("button", { name: "Catalog Movie (2025)", exact: true }).click();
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
    const db = new pg.Client(database);
    await db.connect();
    try {
      await db.query(`DELETE FROM "${schema}".title_details WHERE provider_id='4242'`);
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
