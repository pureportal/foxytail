import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { sectionFolder } from "../support/library-sections";
import { enterCredentials, expect, test, type Page } from "./fixtures";
import { removeSeriesLibrary } from "./support/library-cleanup";

const run = promisify(execFile);
const schema = process.env.MEDIA_DB_SCHEMA!;
const episodes = 5;
const duration = 40;

const chapters = `;FFMETADATA1
[CHAPTER]
TIMEBASE=1/1
START=0
END=2
title=Story
[CHAPTER]
TIMEBASE=1/1
START=2
END=20
title=Opening
[CHAPTER]
TIMEBASE=1/1
START=20
END=40
title=Story
`;

async function createEpisodes() {
  const root = path.resolve("data", schema, `skipping-${randomUUID()}`);
  const folder = path.join(sectionFolder(root, "series"), "Skipping Series", "Season 01");
  await mkdir(folder, { recursive: true });
  const metadata = path.join(root, "chapters.txt");
  await writeFile(metadata, chapters);
  const episode = (number: number) =>
    path.join(folder, `Skipping Series - S01E0${number} - Part ${number}.mp4`);
  await run(process.env.MEDIA_FFMPEG ?? "ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `testsrc2=size=320x180:rate=10:duration=${duration}`,
    "-f",
    "lavfi",
    "-i",
    `sine=frequency=440:duration=${duration}`,
    "-i",
    metadata,
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-map_metadata",
    "2",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-g",
    "10",
    "-c:a",
    "aac",
    episode(1),
  ]);
  for (let number = 2; number <= episodes; number++) await copyFile(episode(1), episode(number));
  return root;
}

const position = (page: Page) =>
  page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime);

async function playing(page: Page, episode: number) {
  const player = page.getByRole("main", { name: "Video player" });
  await expect(player.getByRole("heading", { name: `S01E0${episode}` })).toBeVisible();
  await expect.poll(() => position(page), { timeout: 45000 }).toBeGreaterThan(0);
}

async function finishEpisode(page: Page, episode: number) {
  await playing(page, episode);
  await page.locator("video").evaluate((video: HTMLVideoElement) => {
    video.currentTime = video.duration - 0.5;
  });
}

test.describe("skipping and continuing", () => {
  let library: { id: string };

  test.beforeEach(async ({ page }) => {
    await page.clock.install();
    await page.goto("/");
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/me")).json();
    const created = await page.request.post("/api/v1/libraries", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { name: "Skipping", roots: [{ folder: await createEpisodes() }] },
    });
    expect(created.status()).toBe(201);
    library = await created.json();
    const available = async () =>
      (await (await page.request.get(`/api/v1/series?libraryId=${library.id}`)).json()).items[0]
        ?.availableCount;
    await expect.poll(available, { timeout: 30000 }).toBe(episodes);
    await page.getByRole("button", { name: "Series", exact: true }).click();
    const catalog = page.getByRole("region", { name: "Series library" });
    await catalog.getByRole("button", { name: "Skipping Series", exact: true }).click();
    await catalog.getByRole("button", { name: "Play next", exact: true }).click();
    await playing(page, 1);
  });

  test.afterEach(() => removeSeriesLibrary(library.id, schema));

  test("intros are skipped on request and then automatically", async ({ page }) => {
    const player = page.getByRole("main", { name: "Video player" });
    await player.getByRole("button", { name: "Skip intro", exact: true }).click();
    await expect.poll(() => position(page)).toBeGreaterThanOrEqual(20);
    await expect(player.getByRole("button", { name: "Skip intro", exact: true })).toBeHidden();
    await page.keyboard.press("ArrowRight");
    await player.getByRole("button", { name: "Settings", exact: true }).click();
    await player.getByRole("checkbox", { name: "Skip intros" }).check();
    await player.getByRole("button", { name: "Next episode", exact: true }).click();
    await playing(page, 2);
    await expect.poll(() => position(page), { timeout: 20000 }).toBeGreaterThanOrEqual(20);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("a wrong intro is corrected on the series page", async ({ page }) => {
    const player = page.getByRole("main", { name: "Video player" });
    await page.keyboard.press("ArrowRight");
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    const episode = page.getByRole("button", { name: /episode 2/ });
    await episode.click({ button: "right" });
    await page.getByRole("menuitem", { name: "Intro and credits", exact: true }).click();
    const editor = page.getByRole("dialog", { name: "Intro and credits" });
    await editor.getByLabel("Intro start").fill("0");
    await editor.getByLabel("Intro end").fill("0:30");
    await editor.getByRole("button", { name: "Save", exact: true }).click();
    await expect(editor).toBeHidden();
    await episode.click();
    await playing(page, 2);
    await player.getByRole("button", { name: "Skip intro", exact: true }).click();
    await expect.poll(() => position(page)).toBeGreaterThanOrEqual(30);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("playback asks after several unattended episodes", async ({ page }) => {
    const player = page.getByRole("main", { name: "Video player" });
    const question = page.getByRole("dialog", { name: "Still watching?" });
    await page.clock.fastForward("01:35:00");
    await finishEpisode(page, 1);
    await finishEpisode(page, 2);
    await expect(question).toBeHidden();
    await finishEpisode(page, 3);
    await expect(question).toBeVisible({ timeout: 20000 });
    await expect(player.getByRole("heading", { name: "S01E03" })).toBeVisible();
    await question.getByRole("button", { name: "Keep watching", exact: true }).click();
    await finishEpisode(page, 4);
    await expect(player.getByRole("heading", { name: "S01E05" })).toBeVisible();
    await expect(question).toBeHidden();
    await expect(page.getByRole("alert")).toHaveCount(0);
  });

  test("stopping at the question closes the player", async ({ page }) => {
    const player = page.getByRole("main", { name: "Video player" });
    const question = page.getByRole("dialog", { name: "Still watching?" });
    await page.clock.fastForward("01:35:00");
    for (const episode of [1, 2, 3]) await finishEpisode(page, episode);
    await question.getByRole("button", { name: "Stop", exact: true }).click();
    await expect(player).toBeHidden();
    await expect(page.getByRole("region", { name: "Series library" })).toBeVisible();
  });
});
