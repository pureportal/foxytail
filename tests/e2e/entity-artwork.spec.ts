import { test, expect, openScreen, enterCredentials } from "./fixtures";
import type { Locator } from "@playwright/test";
import type {
  ArtworkRef,
  Movie,
  TelevisionSeries,
  MusicRelease,
  MusicArtist,
} from "@foxytail/contracts";
import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { poster } from "../fixtures/artwork-media";
import { removeMusicCatalog } from "../fixtures/music-catalog";
import { sectionFolder } from "../support/library-sections";

async function decoded(image: Locator) {
  await expect(image).toBeVisible();
  await expect
    .poll(() =>
      image.evaluate(
        (element: HTMLImageElement) =>
          element.complete && element.naturalWidth === 512 && element.naturalHeight === 768,
      ),
    )
    .toBe(true);
}

test("movie, series, album and artist artwork render their own assets in lists and details", async ({
  page,
}, testInfo) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  const data = path.resolve("data", schema);
  const root = path.join(data, `entity-artwork-${randomUUID()}`);
  const movieRoot = path.join(root, "movies");
  const movies = sectionFolder(movieRoot, "movie");
  const showRoot = path.join(root, "shows");
  const series = path.join(sectionFolder(showRoot, "series"), "Echoes");
  const season = path.join(series, "Season 01");
  const musicRoot = path.join(root, "music");
  const artist = path.join(sectionFolder(musicRoot, "music"), "East Wind");
  const album = path.join(artist, "First Light");
  for (const directory of [movies, season, album]) await mkdir(directory, { recursive: true });
  await copyFile(
    path.join(data, "movies", "Synthetic Movie.mp4"),
    path.join(movies, "Feature.mp4"),
  );
  await copyFile(
    path.join(data, "movies", "Synthetic Movie.mp4"),
    path.join(season, "Echoes S01E01.mp4"),
  );
  await writeFile(
    path.join(movies, "movie.nfo"),
    "<movie><title>Artwork Film</title><year>2024</year></movie>",
  );
  await writeFile(path.join(series, "tvshow.nfo"), "<tvshow><title>Echoes</title></tvshow>");
  await writeFile(
    path.join(season, "Echoes S01E01.nfo"),
    "<episodedetails><title>First Orbit</title><season>1</season><episode>1</episode></episodedetails>",
  );
  for (const [file, color] of [
    [path.join(movies, "poster.jpg"), "teal"],
    [path.join(series, "poster.jpg"), "blue"],
    [path.join(season, "Echoes S01E01-poster.jpg"), "red"],
    [path.join(artist, "artist.jpg"), "green"],
    [path.join(album, "cover.jpg"), "orange"],
  ])
    await poster(file!, color!);
  await promisify(execFile)(
    process.env.MEDIA_FFMPEG ?? "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-i",
      path.join(data, "music", "track.flac"),
      "-map",
      "0:a",
      "-c:a",
      "copy",
      "-metadata",
      "artist=East Wind",
      "-metadata",
      "album_artist=East Wind",
      "-metadata",
      "album=First Light",
      "-metadata",
      "title=Opening",
      path.join(album, "Opening.flac"),
    ],
    { windowsHide: true },
  );
  await page.goto("/");
  await enterCredentials(page);
  const signedIn = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/auth/password/sign-in" &&
      response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const libraries: string[] = [];
  try {
    for (const [kind, directory] of [
      ["movie", movieRoot],
      ["series", showRoot],
      ["music", musicRoot],
    ]) {
      const created = await page.request.post("/api/v1/libraries", {
        headers: { "X-CSRF-Token": identity.csrf },
        data: { name: `Artwork ${kind}`, roots: [{ folder: directory }] },
      });
      expect(created.status()).toBe(201);
      libraries.push((await created.json()).id);
    }
    let movie!: Movie, show!: TelevisionSeries, release!: MusicRelease, musician!: MusicArtist;
    await expect
      .poll(
        async () => {
          movie = (
            await (await page.request.get(`/api/v1/movies?libraryId=${libraries[0]}`)).json()
          ).items[0];
          show = (await (await page.request.get(`/api/v1/series?libraryId=${libraries[1]}`)).json())
            .items[0];
          release = (
            await (await page.request.get(`/api/v1/albums?libraryId=${libraries[2]}`)).json()
          ).items[0];
          musician = (
            await (await page.request.get(`/api/v1/artists?libraryId=${libraries[2]}`)).json()
          ).items[0];
          return [
            movie?.artwork?.kind,
            show?.artwork?.kind,
            release?.artwork?.kind,
            musician?.artwork?.kind,
          ];
        },
        { timeout: 45000 },
      )
      .toEqual(["movie", "series", "release", "artist"]);
    for (const entity of [movie, show, release, musician]) {
      const reference: ArtworkRef = entity.artwork!;
      const response = await page.request.get(
        `/api/v1/artwork/${reference.kind}/${reference.id}?fingerprint=${reference.fingerprint}`,
      );
      expect(response.status()).toBe(200);
      expect(response.headers()["content-type"]).toBe("image/jpeg");
    }
    await page.getByRole("button", { name: "Movies", exact: true }).click();
    const movieSection = page.getByRole("region", { name: "Movie library" });
    const movieRow = movieSection
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Artwork Film (2024)", exact: true }) });
    await decoded(movieRow.locator(".artwork img"));
    await expect(movieRow.locator(".artwork img")).toHaveAttribute("src", /^blob:/);
    await movieRow.getByRole("button", { name: "Artwork Film (2024)", exact: true }).click();
    await decoded(movieSection.locator(".entity-hero .artwork img"));
    await movieSection.screenshot({
      path: testInfo.outputPath("movie-artwork.png"),
      animations: "disabled",
    });
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const showSection = page.getByRole("region", { name: "Series library" });
    const showRow = showSection
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: "Echoes", exact: true }) });
    await decoded(showRow.locator(".artwork img"));
    await expect(showRow.locator(".artwork img")).toHaveAttribute("src", /^blob:/);
    await showRow.getByRole("button", { name: "Echoes", exact: true }).click();
    await decoded(showSection.locator(".entity-hero .artwork img"));
    await openScreen(page, "Music");
    const musicSection = page.getByRole("region", { name: "Music library" });
    const portrait = musicSection
      .locator("article")
      .filter({ has: page.getByRole("button", { name: "East Wind", exact: true }) })
      .locator(".artwork img");
    await decoded(portrait);
    await expect(portrait).toHaveAttribute("src", /^blob:/);
    const albumCard = musicSection
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "First Light", exact: true }) });
    await decoded(albumCard.locator(".artwork img"));
    await expect(albumCard.locator(".artwork img")).toHaveAttribute("src", /^blob:/);
    await albumCard.getByRole("button", { name: /^Open / }).click();
    await decoded(musicSection.locator(".entity-hero .artwork img"));
    await musicSection.getByRole("button", { name: "Play album", exact: true }).click();
    const dock = page.getByRole("region", { name: "Now playing", exact: true });
    await decoded(dock.locator(".artwork img"));
    await expect
      .poll(() => page.evaluate(() => navigator.mediaSession.metadata?.artwork[0]?.src))
      .toMatch(/^blob:/);
    await dock.screenshot({
      path: testInfo.outputPath("now-playing-cover.png"),
      animations: "disabled",
    });
    for (const width of [1181, 1041, 1040, 901, 601, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expect
        .poll(() => dock.evaluate((element) => element.scrollWidth <= element.clientWidth), {
          message: `the player bar fits at ${width}px`,
        })
        .toBe(true);
    }
    await decoded(dock.locator(".artwork img"));
    await page.screenshot({
      path: testInfo.outputPath("now-playing-cover-mobile.png"),
      animations: "disabled",
    });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
      .toBe(true);
    await musicSection.screenshot({
      path: testInfo.outputPath("album-artwork-mobile.png"),
      animations: "disabled",
    });
  } finally {
    for (const library of libraries) await removeMusicCatalog(schema, library);
  }
});
