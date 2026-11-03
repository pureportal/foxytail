import { test, expect } from "./fixtures";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { removeMusicCatalog } from "../fixtures/music-catalog";
import type { PlaybackSession } from "@foxytail/contracts";

test("indirect inputs are unplayable and restored media preserves its catalog identity", async ({
  page,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid media-input fixture schema");
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const headers = { "X-CSRF-Token": identity.csrf };
  const root = path.resolve("data", schema, `media-inputs-${randomUUID()}`);
  await mkdir(root, { recursive: true });
  const title = `Single-input-${randomUUID()}`;
  const filename = `${title}.mp4`;
  const source = path.join(root, filename);
  await copyFile(path.resolve("data", schema, "movies", "Synthetic Movie.mp4"), source);
  const original = await readFile(source);
  await writeFile(path.join(root, "Indirect.mp4"), `ffconcat version 1.0\nfile '${filename}'\n`);
  const created = await page.request.post("/api/v1/libraries", {
    headers,
    data: { name: title, folders: [{ kind: "movie", path: root }] },
  });
  expect(created.status()).toBe(200);
  const library = await created.json();
  try {
    const items = async () =>
      (await (await page.request.get(`/api/v1/items?library_id=${library.id}`)).json()).items;
    const scan = async () => {
      const response = await page.request.post(`/api/v1/libraries/${library.id}/scan`, { headers });
      expect(response.status()).toBe(200);
      const job = (await response.json()).job_id;
      await expect
        .poll(
          async () => {
            const response = await page.request.get("/api/v1/jobs");
            expect(response.status()).toBe(200);
            const jobs = await response.json();
            const current = jobs.find((entry: { id: string }) => entry.id === job);
            expect(current?.state).not.toBe("failed");
            return current?.state;
          },
          { timeout: 30000 },
        )
        .toBe("done");
    };
    await expect.poll(async () => (await items()).length, { timeout: 30000 }).toBe(1);
    const item = (await items())[0];
    expect(item.title).toBe(title);
    await page.getByLabel("Search", { exact: true }).fill(title);
    await expect(page.locator("article")).toHaveCount(1);
    const starting = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback/sessions") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Play", exact: true }).click();
    const started = await starting;
    expect(started.status()).toBe(200);
    const active: PlaybackSession = await started.json();
    const player = page.getByRole("main", { name: "Video player" });
    await expect
      .poll(
        () => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0.1);
    const temporary = path.join(root, "replacement.tmp");
    await writeFile(temporary, "ffconcat version 1.0\nfile 'Indirect.mp4'\n");
    await rename(temporary, source);
    expect((await page.request.head(active.media_url)).status()).toBe(409);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    await scan();
    expect((await items()).map((entry: { id: string }) => entry.id)).toEqual([item.id]);
    const tracks = await page.request.get(`/api/v1/items/${item.id}/tracks`);
    expect(tracks.status()).toBe(200);
    expect(await tracks.json()).toEqual([]);
    const unavailable = await page.request.post("/api/v1/playback/sessions", {
      headers,
      data: {
        item_id: item.id,
        capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: ["aac"] },
      },
    });
    expect(unavailable.status()).toBe(404);
    await writeFile(temporary, original);
    await rename(temporary, source);
    await scan();
    await expect.poll(async () => (await items()).length).toBe(1);
    expect((await items())[0].id).toBe(item.id);
    expect((await page.request.head(active.media_url)).status()).toBe(404);
    await page.reload();
    await page.getByLabel("Search", { exact: true }).fill(title);
    await expect(page.locator("article")).toHaveCount(1);
    await page.getByRole("button", { name: "Play", exact: true }).click();
    await expect
      .poll(
        () => player.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0.1);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    expect(await readFile(source)).toEqual(original);
  } finally {
    await removeMusicCatalog(schema, library.id);
  }
});
