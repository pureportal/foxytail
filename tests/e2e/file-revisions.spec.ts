import { test, expect, nowPlaying } from "./fixtures";
import { copyFile, mkdir, readFile, stat, utimes, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { removeMusicCatalog } from "../fixtures/music-catalog";
import { sectionFolder } from "../support/library-sections";

test("same-size media edits with restored timestamps repair the catalog and play revised audio", async ({
  page,
}) => {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid fixture schema");
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const root = path.resolve("data", schema, `file-revisions-${randomUUID()}`);
  const music = sectionFolder(root, "music");
  const file = path.join(music, "Track.flac");
  await mkdir(music, { recursive: true });
  await copyFile(path.resolve("data", schema, "music", "track.flac"), file);
  const response = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "File revisions", roots: [{ folder: root }] },
  });
  expect(response.status()).toBe(200);
  const library = await response.json();
  try {
    const items = async () =>
      (await (await page.request.get(`/api/v1/items?library_id=${library.id}`)).json()).items;
    await expect.poll(async () => (await items()).length, { timeout: 30000 }).toBe(1);
    const initial = (await items())[0];
    expect(initial.title).toBe("Synthetic Track");
    const prepared = await page.request.post("/api/v1/playback/sessions", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: {
        item_id: initial.id,
        music_only: true,
        capabilities: { containers: ["flac"], audio_codecs: ["flac"], video_codecs: [] },
      },
    });
    expect(prepared.status()).toBe(200);
    const session = await prepared.json();
    const old = await page.request.get(session.media_url);
    expect(old.status()).toBe(200);
    const oldEtag = old.headers().etag!;
    const original = await readFile(file);
    const before = await stat(file);
    const position = original.indexOf(Buffer.from("Synthetic Track"));
    expect(position).toBeGreaterThan(-1);
    const edited = Buffer.from(original);
    edited.write("Changed Track 1", position, "utf8");
    expect(edited.length).toBe(original.length);
    await writeFile(file, edited);
    await utimes(file, before.atime, before.mtime);
    const blocked = await page.request.get(session.media_url, {
      headers: { Range: "bytes=0-15", "If-Range": oldEtag },
    });
    expect(blocked.status()).toBe(409);
    await expect
      .poll(async () => (await items())[0]?.title, { timeout: 30000 })
      .toBe("Changed Track 1");
    const updated = (await items())[0];
    expect(updated.id).toBe(initial.id);
    expect((await page.request.get(session.media_url)).status()).toBe(404);
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("button", { name: "Music", exact: true })
      .click();
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Tracks", exact: true })
      .click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: "Changed Track 1", exact: true }) });
    await expect(row).toBeVisible();
    await row.getByRole("button", { name: "Play Changed Track 1", exact: true }).click();
    const player = nowPlaying(page, "Changed Track 1");
    await expect
      .poll(
        () => player.locator("audio").evaluate((audio: HTMLAudioElement) => audio.currentTime),
        { timeout: 20000 },
      )
      .toBeGreaterThan(0.1);
    const source = await player.locator("audio").getAttribute("src");
    if (!source) throw new Error("Audio source is missing");
    const active = new URL(source, page.url());
    const bytes = await page.request.get(active.toString());
    expect(bytes.status()).toBe(200);
    expect(await bytes.body()).toEqual(edited);
    expect(bytes.headers().etag).not.toBe(oldEtag);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    expect(await readFile(file)).toEqual(edited);
  } finally {
    await removeMusicCatalog(schema, library.id);
  }
});
