import {
  test,
  expect,
  openPlayerTracks,
  playFromCard,
  recentlyAdded,
  subtitleChoices,
  enterCredentials,
} from "./fixtures";
import { copyFile, mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import { sectionFolder } from "../support/library-sections";

test("playback storage pressure recovers and reuses actual rendered captions", async ({ page }) => {
  test.setTimeout(180000);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid cache fixture schema");
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/me")).json();
  const headers = { "X-CSRF-Token": identity.csrf };
  const libraryRoot = path.resolve("data", schema, `playback-cache-${randomUUID()}`);
  const root = sectionFolder(libraryRoot, "movie");
  await mkdir(root, { recursive: true });
  await copyFile(
    path.resolve("data", schema, "movies", "Synthetic Movie.mp4"),
    path.join(root, "Cache.mp4"),
  );
  await writeFile(path.join(root, "Cache.nfo"), "<movie><title>Cache pressure</title></movie>");
  const created = await page.request.post("/api/v1/libraries", {
    headers,
    data: { name: "Cache pressure", roots: [{ folder: libraryRoot }] },
  });
  expect(created.status()).toBe(201);
  const library = await created.json();
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  const cacheSettings = "/api/v1/settings/playback-cache";
  const original = (await (await page.request.get(cacheSettings)).json()).policy;
  let policy = original;
  const limitCache = async (maxBytes: number) => {
    const response = await page.request.put(cacheSettings, {
      headers,
      data: { ...policy, maxBytes },
    });
    expect(response.status()).toBe(200);
    policy = await response.json();
  };
  const held: string[] = [];
  try {
    const items = async () =>
      (await (await page.request.get(`/api/v1/items?libraryId=${library.id}`)).json()).items;
    await expect.poll(async () => (await items()).length, { timeout: 30000 }).toBe(1);
    const item = (await items())[0];
    const tracks = await (await page.request.get(`/api/v1/items/${item.id}/tracks`)).json();
    const file = tracks.files[0].fileId;
    const open = (subtitleOffsetMs: number) =>
      page.request.post("/api/v1/playback-sessions", {
        headers,
        data: {
          itemId: item.id,
          fileId: file,
          subtitleTrack: 3,
          subtitleOffsetMs,
          capabilities: { containers: ["mp4"], videoCodecs: ["h264"], audioCodecs: ["aac"] },
        },
      });
    const settled = async () =>
      Number(
        (
          await database.query(
            `SELECT count(*) FROM "${schema}".playback_artifacts WHERE state='evicting' OR (library_id=$1 AND state IN ('queued','building'))`,
            [library.id],
          )
        ).rows[0].count,
      ) === 0;
    for (const offset of [1000, 2000]) {
      const response = await open(offset);
      expect(response.status()).toBe(200);
      held.push((await response.json()).sessionId);
    }
    const budget = Number(
      (
        await database.query(
          `SELECT a.budget_bytes FROM "${schema}".playback_sessions p JOIN "${schema}".playback_artifacts a ON a.id=p.subtitle_artifact_id WHERE p.id=$1`,
          [held[0]],
        )
      ).rows[0].budget_bytes,
    );
    let full = false;
    for (let attempt = 0; attempt < 8 && !full; attempt++) {
      await expect.poll(settled, { timeout: 30000 }).toBe(true);
      const usage = await (await page.request.get(cacheSettings)).json();
      await limitCache(usage.usedBytes + usage.reservedBytes + budget - 1);
      const response = await open((held.length + 1) * 1000);
      if (response.status() === 200) {
        held.push((await response.json()).sessionId);
        continue;
      }
      expect(response.status()).toBe(503);
      const { reason } = await response.json();
      full = reason === "playback_cache_full";
      if (!full) expect(reason).toBe("playback_cache_cleanup");
    }
    expect(full).toBe(true);
    const card = await recentlyAdded(page, "movies", "Cache pressure");
    await playFromCard(page, card);
    const dialog = page.getByRole("main", { name: "Video player" });
    await openPlayerTracks(dialog);
    const subtitleOff = subtitleChoices(dialog).getByRole("radio", { name: "Off", exact: true });
    await expect(subtitleOff).toBeEnabled();
    await subtitleChoices(dialog)
      .getByRole("radio", { name: /English.*Text/ })
      .click();
    await expect(page.getByRole("alert")).toContainText("Playback storage is full.");
    await dialog.getByRole("button", { name: "Close player", exact: true }).click();
    for (const id of held)
      expect(
        (await page.request.delete(`/api/v1/playback-sessions/${id}`, { headers })).status(),
      ).toBe(204);
    await limitCache(original.maxBytes);
    const successful: Array<{ sessionId: string; subtitleUrl: string }> = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      const opened = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/playback-sessions") &&
          response.request().method() === "POST",
      );
      await playFromCard(page, card);
      const response = await opened;
      expect(response.status()).toBe(200);
      const session = await response.json();
      expect(session.subtitleUrl).toBeTruthy();
      successful.push(session);
      await openPlayerTracks(dialog);
      await expect(subtitleOff).toBeEnabled({ timeout: 65000 });
      await expect(
        subtitleChoices(dialog).getByRole("radio", { name: /English.*Text/ }),
      ).toBeChecked();
      await expect
        .poll(
          () =>
            dialog
              .locator("video")
              .evaluate((video: HTMLVideoElement) =>
                Array.from(video.textTracks).some(
                  (track) =>
                    track.mode === "hidden" &&
                    Array.from(track.cues ?? []).some((cue) =>
                      (cue as VTTCue).text.includes("First subtitle"),
                    ),
                ),
              ),
          { timeout: 15000 },
        )
        .toBe(true);
      expect((await page.request.get(session.subtitleUrl)).status()).toBe(200);
      const revoked = page.waitForResponse(
        (response) =>
          response.request().method() === "DELETE" &&
          response.url().endsWith(`/api/v1/playback-sessions/${session.sessionId}`),
      );
      await dialog.getByRole("button", { name: "Close player", exact: true }).click();
      expect((await revoked).status()).toBe(204);
      await expect(dialog).toHaveCount(0);
      expect((await page.request.get(session.subtitleUrl)).status()).toBe(404);
    }
    const references = await database.query(
      `SELECT a.id AS artifact_id,a.generation FROM "${schema}".playback_sessions p JOIN "${schema}".playback_artifacts a ON a.id=p.subtitle_artifact_id WHERE p.id=ANY($1::uuid[])`,
      [successful.map((session) => session.sessionId)],
    );
    expect(references.rows).toHaveLength(2);
    expect(references.rows[0]).toEqual(references.rows[1]);
    const jobs = await database.query(
      `SELECT count(*) FROM "${schema}".jobs WHERE kind='transcode' AND payload->>'artifact_id'=$1`,
      [references.rows[0].artifact_id],
    );
    expect(Number(jobs.rows[0].count)).toBe(1);
  } finally {
    try {
      if (policy.maxBytes !== original.maxBytes) await limitCache(original.maxBytes);
      await database.query(
        `UPDATE "${schema}".playback_sessions SET cancelled=true WHERE file_id IN (SELECT f.id FROM "${schema}".media_files f JOIN "${schema}".items i ON i.id=f.item_id WHERE i.library_id=$1)`,
        [library.id],
      );
      await database.query(`DELETE FROM "${schema}".jobs WHERE payload->>'library_id'=$1`, [
        library.id,
      ]);
      await database.query(
        `DELETE FROM "${schema}".playback_sessions WHERE file_id IN (SELECT f.id FROM "${schema}".media_files f JOIN "${schema}".items i ON i.id=f.item_id WHERE i.library_id=$1)`,
        [library.id],
      );
      await database.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library.id]);
    } finally {
      await database.end();
    }
  }
});
