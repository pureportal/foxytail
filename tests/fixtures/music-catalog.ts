import { copyFile, mkdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import pg from "pg";
import type { CatalogPage, Item, Library } from "@foxytail/contracts";
import { sectionFolder } from "../support/library-sections.ts";

type FixtureApi = <T>(route: string, method?: string, body?: unknown) => Promise<T>;

export async function createMusicCatalog(schema: string, api: FixtureApi, count: number) {
  if (!/^e2e_[a-f0-9]{16}$/.test(schema) || !Number.isInteger(count) || count < 51 || count > 500)
    throw new Error("Invalid music catalog fixture");
  const root = path.resolve("data", schema, `music-catalog-${randomUUID()}`);
  const folder = sectionFolder(root, "music");
  await mkdir(folder, { recursive: true });
  for (let index = 0; index < count; index++)
    await copyFile(
      path.resolve("data", schema, "music", "track.flac"),
      path.join(folder, `${index}.flac`),
    );
  const library = await api<{ id: string }>("/api/v1/libraries", "POST", {
    name: "Paged music",
    roots: [{ folder: root }],
  });
  try {
    let scanned = 0;
    let secondsWithoutProgress = 0;
    while (scanned !== count) {
      if (secondsWithoutProgress === 120)
        throw new Error(`Music catalog scan stopped at ${scanned} of ${count} tracks`);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      const libraries = (await api<{ items: Library[] }>("/api/v1/libraries?limit=100")).items;
      const found = libraries.find((entry) => entry.id === library.id)?.count ?? 0;
      secondsWithoutProgress = found === scanned ? secondsWithoutProgress + 1 : 0;
      scanned = found;
    }
    const items: Item[] = [];
    const seen = new Set<string>();
    let cursor: string | null = null;
    do {
      const page: CatalogPage = await api(
        `/api/v1/items?section=music&libraryId=${library.id}&limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
      );
      items.push(...page.items);
      cursor = page.nextCursor ?? null;
      if (cursor && seen.has(cursor)) throw new Error("Music catalog fixture repeated a page");
      if (cursor) seen.add(cursor);
    } while (cursor && items.length <= count);
    if (items.length !== count) throw new Error("Incomplete music catalog fixture");
    for (const [index, item] of items.entries()) {
      const number = String(index).padStart(3, "0");
      item.title = `Window Track ${number}`;
      await api(`/api/v1/items/${item.id}`, "PATCH", {
        title: item.title,
        metadata: {
          artist: `Window Artist ${number}`,
          album_artist: `Window Artist ${number}`,
          album: `Window Album ${number}`,
          track: "1",
          disc: "1",
        },
        lockedFields: [],
      });
    }
    return { libraryId: library.id, items };
  } catch (error) {
    await removeMusicCatalog(schema, library.id);
    throw error;
  }
}

export async function removeMusicCatalog(
  schema: string,
  libraryId: string,
  playlistIds: string[] = [],
) {
  if (!/^e2e_[a-f0-9]{16}$/.test(schema) || !/^[a-f0-9-]{36}$/.test(libraryId))
    throw new Error("Invalid music fixture cleanup");
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await db.connect();
  try {
    await db.query(`DELETE FROM "${schema}".playlists WHERE id=ANY($1::uuid[])`, [playlistIds]);
    await db.query(
      `DELETE FROM "${schema}".jobs WHERE payload->>'library_id' IN (SELECT id::text FROM "${schema}".libraries WHERE id=$1 OR parent_id=$1)`,
      [libraryId],
    );
    await db.query(
      `DELETE FROM "${schema}".playback_sessions WHERE file_id IN (SELECT f.id FROM "${schema}".media_files f JOIN "${schema}".items i ON i.id=f.item_id WHERE i.library_id=$1)`,
      [libraryId],
    );
    await db.query(
      `DELETE FROM "${schema}".music_queues WHERE items && ARRAY(SELECT id FROM "${schema}".items WHERE library_id=$1)`,
      [libraryId],
    );
    await db.query(`DELETE FROM "${schema}".libraries WHERE id=$1`, [libraryId]);
  } finally {
    await db.end();
  }
}
