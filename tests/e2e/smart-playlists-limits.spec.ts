import { test, expect, openScreen } from "./fixtures";
import { withMusicLibrary } from "./music-fixture";
import type { Identity, Library, Playlist } from "@foxytail/contracts";
import pg from "pg";

test("large smart matches keep rows bounded and require narrowing before playback", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  await withMusicLibrary(page, "Bounded smart music", async (root) => {
    const libraries: Library[] = await (await page.request.get("/api/v1/libraries")).json();
    const library = libraries.find((value) => value.name === "Bounded smart music")!;
    await expect
      .poll(async () => {
        const current: Library[] = await (await page.request.get("/api/v1/libraries")).json();
        return Boolean(current.find((value) => value.id === library.id)?.scanned_at);
      })
      .toBe(true);
    const schema = process.env.MEDIA_DB_SCHEMA!;
    if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid playlist fixture schema");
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
        `WITH created AS (INSERT INTO "${schema}".items(id,library_id,kind,title,sort_title) SELECT gen_random_uuid(),$1,'music','Window '||lpad(n::text,5,'0'),'Window '||lpad(n::text,5,'0') FROM generate_series(0,10000) n RETURNING id) INSERT INTO "${schema}".media_files(id,item_id,path,size,file_revision,fingerprint,probe) SELECT gen_random_uuid(),id,$2||'/'||id::text||'.flac',1,repeat('a',64),repeat('a',64),'{}'::jsonb FROM created`,
        [library.id, root],
      );
    } finally {
      await db.end();
    }
    const created = await page.request.post("/api/v1/music/playlists", {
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
    expect(created.status()).toBe(200);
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
          new URL(response.url()).pathname === `/api/v1/music/playlists/${id}` &&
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
      await expect(rows.getByRole("button").first()).toBeDisabled();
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
      const playlist: Playlist = await (
        await page.request.get(`/api/v1/music/playlists/${id}`)
      ).json();
      expect(
        (
          await page.request.delete(`/api/v1/music/playlists/${id}?revision=${playlist.revision}`, {
            headers: { "X-CSRF-Token": identity.csrf },
          })
        ).status(),
      ).toBe(204);
    }
  });
});
