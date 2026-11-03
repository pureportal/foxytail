import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "dotenv";
import { expect, openScreen, test, type Page } from "./fixtures";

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
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
}

async function csrf(page: Page) {
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  return { "X-CSRF-Token": identity.csrf as string };
}

async function createLibrary(page: Page, name: string, kind: string, root: string) {
  const created = await page.request.post("/api/v1/libraries", {
    headers: await csrf(page),
    data: { name, folders: [{ kind, path: root }] },
  });
  expect(created.status()).toBe(200);
  return (await created.json()).id as string;
}

async function videoTime(page: Page) {
  return page
    .locator("video")
    .evaluate((video: HTMLVideoElement) => video.currentTime, undefined, { timeout: 5000 });
}

test("started movies and the next episode of a followed series lead the Library", async ({
  page,
}) => {
  test.setTimeout(300000);
  const root = path.resolve("data", schema, `continue-${randomUUID()}`);
  const movies = path.join(root, "movies");
  const series = path.join(root, "series", "Next Lab", "Season 01");
  await createVideo(path.join(movies, "Resume Lab.mp4"), 60);
  await createVideo(path.join(series, "Next Lab S01E01.mp4"), 12);
  await createVideo(path.join(series, "Next Lab S01E02.mp4"), 12);

  await signIn(page);
  const row = page.getByRole("region", { name: "Continue watching", exact: true });
  await expect(row).toHaveCount(0);
  const movieLibrary = await createLibrary(page, "Resume movies", "movie", movies);
  const seriesLibrary = await createLibrary(
    page,
    "Next series",
    "series",
    path.dirname(path.dirname(series)),
  );
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/items?library_id=${movieLibrary}`)).json()).items
          .length,
      { timeout: 60000 },
    )
    .toBe(1);
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/items?library_id=${seriesLibrary}`)).json()).items
          .length,
      { timeout: 60000 },
    )
    .toBe(2);

  await page.getByLabel("Search", { exact: true }).fill("Resume Lab");
  await expect(page.locator("article")).toHaveCount(1);
  await page.getByRole("button", { name: /^(Play|Resume)$/ }).click();
  const player = page.getByRole("main", { name: "Video player" });
  await expect.poll(() => videoTime(page), { timeout: 65000 }).toBeGreaterThan(0.1);
  await expect(player.getByRole("button", { name: "Start over", exact: true })).toHaveCount(0);
  await page.locator("video").evaluate((video: HTMLVideoElement) => {
    video.pause();
    video.currentTime = 30;
  });
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);

  await page.getByRole("button", { name: "Clear search", exact: true }).click();
  const resume = row.getByRole("button", { name: "Resume Resume Lab", exact: true });
  await expect(resume).toBeVisible();
  await page.screenshot({ path: "test-results/continue-watching-desktop.png" });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(resume).toBeVisible();
  await page.screenshot({ path: "test-results/continue-watching-phone.png" });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  await page.getByLabel("Search", { exact: true }).fill("Resume");
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();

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
    await (await page.request.get(`/api/v1/items?library_id=${seriesLibrary}`)).json()
  ).items as { id: string; title: string; metadata: Record<string, unknown> }[];
  const first = episodes.find((item) => JSON.stringify(item).includes("S01E01")) ?? episodes[0]!;
  const second = episodes.find((item) => item.id !== first.id)!;
  const marked = await page.request.put(`/api/v1/items/${first.id}/watched`, {
    headers: await csrf(page),
    data: { watched: true },
  });
  expect(marked.status()).toBeLessThan(300);

  await page.reload();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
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
        new URL(response.url()).pathname.startsWith("/api/v1/continue-watching/") &&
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
  await page.getByLabel("Search", { exact: true }).fill("Resume Lab");
  await expect(page.locator("article")).toHaveCount(1);
  await page.getByRole("button", { name: /^(Play|Resume)$/ }).click();
  await expect.poll(() => videoTime(page), { timeout: 65000 }).toBeGreaterThanOrEqual(28);
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);
  await page.getByRole("button", { name: "Clear search", exact: true }).click();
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
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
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
  const queue = await (await page.request.get("/api/v1/television/queue")).json();
  expect(queue.next.item_id).toBe(second.id);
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
  await openScreen(page, "Library");

  const movie = (await (await page.request.get(`/api/v1/items?library_id=${movieLibrary}`)).json())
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
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await expect(row).toHaveCount(0);
});
