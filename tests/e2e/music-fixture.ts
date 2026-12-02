import { expect, type Page } from "@playwright/test";
import { copyFile, mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import type { Library } from "@foxytail/contracts";
import { sectionFolder } from "../support/library-sections";

export async function withMusicLibrary(
  page: Page,
  name: string,
  work: (root: string) => Promise<void>,
) {
  const schema = process.env.MEDIA_DB_SCHEMA!;
  if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const libraryRoot = path.resolve("data", schema, `music-${randomUUID()}`);
  const root = sectionFolder(libraryRoot, "music");
  await mkdir(root, { recursive: true });
  for (const file of ["track.flac", "track.lrc", "second.flac", "second.txt"])
    await copyFile(path.resolve("data", schema, "music", file), path.join(root, file));
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const created = await page.request.post("/api/v1/libraries", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name, roots: [{ folder: libraryRoot }] },
  });
  expect(created.status()).toBe(200);
  const library: Library = await created.json();
  try {
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/music/releases?library_id=${library.id}`)).json())
            .items[0]?.track_count,
        { timeout: 60000 },
      )
      .toBe(2);
    await work(root);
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
      await db.query(`DELETE FROM "${schema}".music_queues WHERE profile_id=$1`, [
        identity.profile_id,
      ]);
      await db.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [library.id]);
    } finally {
      await db.end();
    }
  }
}
