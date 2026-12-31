import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "dotenv";
import {
  expect,
  openScreen,
  playFromCard,
  recentlyAdded,
  test,
  type Page,
  enterCredentials,
} from "./fixtures";
import { sectionFolder } from "../support/library-sections";

config({ quiet: true });
const run = promisify(execFile);
const schema = process.env.MEDIA_DB_SCHEMA!;

async function createVideo(file: string, seconds: number) {
  await mkdir(path.dirname(file), { recursive: true });
  await run(
    process.env.MEDIA_FFMPEG ?? "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `testsrc2=size=320x180:rate=24:duration=${seconds}`,
      "-f",
      "lavfi",
      "-i",
      `sine=frequency=440:duration=${seconds}`,
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-g",
      "24",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      file,
    ],
    { windowsHide: true },
  );
}

async function signIn(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

async function csrf(page: Page) {
  const identity = await (await page.request.get("/api/v1/me")).json();
  return { "X-CSRF-Token": identity.csrf as string };
}

async function createLibrary(page: Page, name: string, root: string) {
  const created = await page.request.post("/api/v1/libraries", {
    headers: await csrf(page),
    data: { name, roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(201);
  return (await created.json()).id as string;
}

async function videoTime(page: Page) {
  return page
    .locator("video")
    .evaluate((video: HTMLVideoElement) => video.currentTime, undefined, { timeout: 5000 });
}

test("started movies and the next episode of a followed series lead Home", async ({ page }) => {
  test.setTimeout(300000);
  const root = path.resolve("data", schema, `continue-${randomUUID()}`);
  const movieRoot = path.join(root, "movies");
  const seriesRoot = path.join(root, "series");
  const series = path.join(sectionFolder(seriesRoot, "series"), "Next Lab", "Season 01");
  await createVideo(path.join(sectionFolder(movieRoot, "movie"), "Resume Lab.mp4"), 60);
  await createVideo(path.join(series, "Next Lab S01E01.mp4"), 12);
  await createVideo(path.join(series, "Next Lab S01E02.mp4"), 12);

  await signIn(page);
  const row = page.getByRole("region", { name: "Continue watching", exact: true });
  await expect(row).toHaveCount(0);
  const movieLibrary = await createLibrary(page, "Resume movies", movieRoot);
  const seriesLibrary = await createLibrary(page, "Next series", seriesRoot);
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/items?libraryId=${movieLibrary}`)).json()).items
          .length,
      { timeout: 60000 },
    )
    .toBe(1);
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/items?libraryId=${seriesLibrary}`)).json()).items
          .length,
      { timeout: 60000 },
    )
    .toBe(2);

  await playFromCard(page, await recentlyAdded(page, "movies", "Resume Lab"));
  const player = page.getByRole("main", { name: "Video player" });
  await expect.poll(() => videoTime(page), { timeout: 65000 }).toBeGreaterThan(0.1);
  await expect(player.getByRole("button", { name: "Start over", exact: true })).toHaveCount(0);
  await page.locator("video").evaluate((video: HTMLVideoElement) => {
    video.pause();
    video.currentTime = 30;
  });
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);

  const resume = row.getByRole("button", { name: "Resume Resume Lab", exact: true });
  await expect(resume).toBeVisible();
  await page.screenshot({ path: "test-results/continue-watching-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(resume).toBeVisible();
  await page.screenshot({ path: "test-results/continue-watching-phone.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  await resume.click({ button: "right" });
  await expect(page.getByRole("menuitem")).toHaveText([
    "Resume",
    "Details",
    "Remove from Continue watching",
  ]);
  await page.getByRole("menuitem", { name: "Details", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Resume Lab", level: 1, exact: true }),
  ).toBeVisible();
  await page.goBack();

  await resume.click();
  await expect(player).toBeVisible();
  await expect.poll(() => videoTime(page), { timeout: 65000 }).toBeGreaterThanOrEqual(28);
  const startOver = player.getByRole("button", { name: "Start over", exact: true });
  await expect(startOver).toBeVisible();
  await startOver.click();
  await expect(startOver).toHaveCount(0);
  await expect.poll(() => videoTime(page)).toBeLessThan(10);
  await page.locator("video").evaluate((video: HTMLVideoElement) => {
    video.pause();
    video.currentTime = 30;
  });
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);

  const episodes = (
    await (await page.request.get(`/api/v1/items?libraryId=${seriesLibrary}`)).json()
  ).items as { id: string; title: string; metadata: Record<string, unknown> }[];
  const first = episodes.find((item) => JSON.stringify(item).includes("S01E01")) ?? episodes[0]!;
  const second = episodes.find((item) => item.id !== first.id)!;
  const marked = await page.request.put(`/api/v1/items/${first.id}/watched`, {
    headers: await csrf(page),
    data: { watched: true },
  });
  expect(marked.status()).toBeLessThan(300);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const next = row.getByRole("button", { name: /^Play next / });
  await expect(next).toHaveCount(1);
  await expect(row.locator("li").first().getByRole("button").first()).toHaveAccessibleName(
    /^Play next /,
  );
  await expect(row.locator("li").nth(1).getByRole("button").first()).toHaveAccessibleName(
    /^Resume /,
  );
  await page.screenshot({ path: "test-results/continue-watching-next-up.png" });

  const removal = () =>
    page.waitForResponse(
      (response) =>
        response.request().method() === "DELETE" &&
        new URL(response.url()).pathname.startsWith("/api/v1/continue-watching-items/") &&
        response.status() === 204,
    );
  let removed = removal();
  await row
    .getByRole("button", { name: "Remove Resume Lab from Continue watching", exact: true })
    .click();
  await expect(resume).toHaveCount(0);
  await removed;
  await page.reload();
  await expect(next).toHaveCount(1);
  await expect(resume).toHaveCount(0);
  await playFromCard(page, await recentlyAdded(page, "movies", "Resume Lab"));
  await expect.poll(() => videoTime(page), { timeout: 65000 }).toBeGreaterThanOrEqual(28);
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);
  await expect(resume).toBeVisible();

  await next.click();
  await expect(player.getByRole("heading", { name: second.title, exact: true })).toBeVisible();
  await expect.poll(() => videoTime(page), { timeout: 65000 }).toBeGreaterThan(0.1);
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);
  const removeSeries = row.getByRole("button", {
    name: "Remove Next Lab from Continue watching",
    exact: true,
  });
  removed = removal();
  await removeSeries.click();
  await expect(removeSeries).toHaveCount(0);
  await removed;
  await page.reload();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(resume).toBeVisible();
  await expect(removeSeries).toHaveCount(0);

  await openScreen(page, "Series");
  await page
    .getByRole("button", { name: /Next Lab/ })
    .first()
    .click();
  await page
    .getByRole("button", { name: /Season 1, episode 1\b/ })
    .first()
    .click();
  await expect(player.getByRole("heading", { name: first.title, exact: true })).toBeVisible();
  await expect.poll(() => videoTime(page), { timeout: 65000 }).toBeGreaterThan(0.1);
  const queue = await (await page.request.get("/api/v1/video-queues/current")).json();
  expect(queue.next.itemId).toBe(second.id);
  await player.getByRole("button", { name: "Next episode", exact: true }).click();
  await expect(player.getByRole("heading", { name: second.title, exact: true })).toBeVisible();
  await expect
    .poll(
      () =>
        page
          .locator("video")
          .evaluate((video: HTMLVideoElement) => video.currentTime)
          .catch(() => 0),
      { timeout: 65000 },
    )
    .toBeGreaterThan(0.1);
  await expect(player.getByRole("button", { name: "Previous episode", exact: true })).toBeVisible();
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);
  await openScreen(page, "Home");

  const movie = (await (await page.request.get(`/api/v1/items?libraryId=${movieLibrary}`)).json())
    .items[0];
  await page.request.put(`/api/v1/items/${movie.id}/watched`, {
    headers: await csrf(page),
    data: { watched: true },
  });
  await page.request.put(`/api/v1/items/${second.id}/watched`, {
    headers: await csrf(page),
    data: { watched: true },
  });
  await page.reload();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
});
