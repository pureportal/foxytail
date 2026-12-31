import { test, expect, openScreen, enterCredentials } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";
import type { Identity, Library, Playlist } from "@foxytail/contracts";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";

test("large smart matches keep rows bounded and require narrowing before playback", async ({
  page,
}) => {
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity: Identity = await (await page.request.get("/api/v1/me")).json();
  await withMusicLibrary(page, "Bounded smart music", async () => {
    const libraries: Library[] = (
      await (await page.request.get("/api/v1/libraries?limit=100")).json()
    ).items;
    const library = libraries.find((value) => value.name === "Bounded smart music")!;
    await expect
      .poll(async () => {
        const current: Library[] = (
          await (await page.request.get("/api/v1/libraries?limit=100")).json()
        ).items;
        return Boolean(current.find((value) => value.id === library.id)?.scannedAt);
      })
      .toBe(true);
    const schema = process.env.MEDIA_DB_SCHEMA!;
    if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid playlist fixture schema");
    const seeds = path.resolve("data", schema, `smart-limits-${randomUUID()}`);
    await mkdir(seeds);
    for (let start = 0; start <= 10000; start += 500)
      await Promise.all(
        Array.from({ length: Math.min(500, 10001 - start) }, (_, offset) =>
          writeFile(path.join(seeds, `${String(start + offset).padStart(5, "0")}.seed`), ""),
        ),
      );
    const db = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    await db.connect();
    try {
      await db.query(
        `WITH created AS (INSERT INTO "${schema}".items(id,library_id,kind,title,sort_title) SELECT gen_random_uuid(),$1,'music','Window '||lpad(n::text,5,'0'),'Window '||lpad(n::text,5,'0') FROM generate_series(0,10000) n RETURNING id,title) INSERT INTO "${schema}".media_files(id,item_id,path,size,file_revision,fingerprint,probe) SELECT gen_random_uuid(),id,$2||'/'||split_part(title,' ',2)||'.seed',1,repeat('a',64),repeat('a',64),'{}'::jsonb FROM created`,
        [library.id, seeds],
      );
      await db.query(`ANALYZE "${schema}".items, "${schema}".media_files`);
    } finally {
      await db.end();
    }
    const created = await page.request.post("/api/v1/playlists", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: {
        name: "Bounded rules",
        definition: {
          kind: "smart",
          rules: {
            mode: "all",
            conditions: [
              { field: "library", id: library.id },
              { field: "title", contains: "Window" },
            ],
          },
        },
      },
    });
    expect(created.status()).toBe(201);
    const { id } = await created.json();
    try {
      await openScreen(page, "Music");
      await page
        .getByRole("navigation", { name: "Music views", exact: true })
        .getByRole("button", { name: "Playlists", exact: true })
        .click();
      const panel = page.getByRole("region", { name: "Playlists", exact: true });
      const selected = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === `/api/v1/playlists/${id}` &&
          response.request().method() === "GET",
      );
      await panel.getByRole("button", { name: "Bounded rules", exact: true }).click();
      const loaded = await selected;
      expect(loaded.status()).toBe(200);
      expect((await loaded.json()).id).toBe(id);
      const rows = panel.getByRole("list", { name: "Playlist tracks", exact: true });
      await expect(rows.getByRole("listitem")).toHaveCount(50);
      await expect(rows.getByText("Window 00000", { exact: true })).toBeVisible();
      await expect(
        panel.getByText("Add rules to reduce this playlist to 10,000 tracks.", { exact: true }),
      ).toBeVisible();
      await expect(
        panel.getByRole("button", { name: "Play playlist", exact: true }),
      ).toBeDisabled();
      await expect(
        rows.getByRole("button", { name: "Play Window 00000", exact: true }),
      ).toBeDisabled();
      await panel.getByRole("button", { name: "Next tracks", exact: true }).click();
      await expect(rows.getByText("Window 00050", { exact: true })).toBeVisible();
      await expect(rows.getByRole("listitem")).toHaveCount(50);
      await panel.getByRole("button", { name: "Edit rules", exact: true }).click();
      const form = page.getByRole("form", { name: "Edit playlist", exact: true });
      await form
        .getByRole("group", { name: "Rule 2", exact: true })
        .getByLabel("Contains", { exact: true })
        .fill("Window 00007");
      await form.getByRole("button", { name: "Save playlist", exact: true }).click();
      await expect(rows.getByRole("listitem")).toHaveCount(1);
      await expect(rows.getByText("Window 00007", { exact: true })).toBeVisible();
      await expect(panel.getByRole("button", { name: "Play playlist", exact: true })).toBeEnabled();
      await expect(
        panel.getByText("Add rules to reduce this playlist to 10,000 tracks.", { exact: true }),
      ).toHaveCount(0);
      await expect(
        panel.getByRole("navigation", { name: "Playlist pages", exact: true }),
      ).toHaveCount(0);
    } finally {
      await rm(seeds, { recursive: true, force: true });
      const playlist: Playlist = await (await page.request.get(`/api/v1/playlists/${id}`)).json();
      expect(
        (
          await page.request.delete(`/api/v1/playlists/${id}?revision=${playlist.revision}`, {
            headers: { "X-CSRF-Token": identity.csrf },
          })
        ).status(),
      ).toBe(204);
    }
  });
});
