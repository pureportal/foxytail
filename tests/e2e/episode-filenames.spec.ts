import { test, expect, openDownloads, chooseLibrary } from "./fixtures";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { completedDownload } from "../fixtures/completed-download";

for (const kind of ["series", "anime"] as const) {
  test(`${kind} filename coverage requires confirmation and imports one playable multi-episode file`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240000);
    const id = randomUUID();
    const requestId = randomUUID();
    const title = `Filename ${kind} ${id}`;
    const absolute = kind === "anime";
    if (absolute) await page.setViewportSize({ width: 390, height: 844 });
    const episodes = absolute ? [12, 13] : [1, 2];
    const filename = absolute ? "Anime - 012-013 [1080p].mp4" : "Series.S01E01E02.mp4";
    const service = await completedDownload(id);
    const db = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
    const incoming = path.join(data, `episode-incoming-${id}`);
    const root = path.join(data, `episode-library-${id}`);
    const source = path.join(incoming, `foxytail-${id}`, filename);
    const destination = path.join(root, `foxytail-${id}`, filename);
    await mkdir(path.dirname(source), { recursive: true });
    await mkdir(root);
    await copyFile(path.join(data, "movies", "Synthetic Movie.mp4"), source);
    let integration: string | undefined;
    let connected = false;
    try {
      await page.goto("/");
      await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
      await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
      const identity = await (await page.request.get("/api/v1/auth/me")).json();
      const headers = { "X-CSRF-Token": identity.csrf };
      const createdLibrary = await page.request.post("/api/v1/libraries", {
        headers,
        data: { name: title, managed: true, folders: [{ kind, path: root }] },
      });
      expect(createdLibrary.status()).toBe(200);
      const library = (await createdLibrary.json()).id;
      const createdIntegration = await page.request.post("/api/v1/integrations", {
        headers,
        data: {
          name: title,
          kind: "sabnzbd",
          base_url: service.url,
          secret: service.secret,
          options: { download_path: { remote_root: "/downloads", local_root: incoming } },
        },
      });
      expect(createdIntegration.status()).toBe(200);
      integration = (await createdIntegration.json()).id;
      await db.connect();
      connected = true;
      expect(process.env.MEDIA_DB_SCHEMA).toMatch(/^e2e_[a-f0-9]{16}$/);
      await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA}"`);
      const provider = absolute ? "anilist" : "tmdb";
      const entity = absolute ? "anime" : "tv";
      const snapshot = {
        provider,
        reference: { entity, id: "7002", locale: "en-US" },
        fields: { title },
        external_ids: { [`${provider}:${entity}`]: { entity, id: "7002" } },
        fetched_at: new Date().toISOString(),
        attribution: "Fixture provider",
      };
      await db.query(
        "INSERT INTO requests(id,profile_id,kind,title,status,scope,source_metadata) VALUES($1,$2,$3,$4,'validating',$5,$6)",
        [
          requestId,
          identity.profile_id,
          kind,
          title,
          absolute ? { type: "title" } : { type: "season", season: 1 },
          snapshot,
        ],
      );
      await db.query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)", [
        requestId,
        identity.profile_id,
      ]);
      for (const episode of episodes)
        await db.query("INSERT INTO request_episodes(request_id,season,episode) VALUES($1,$2,$3)", [
          requestId,
          absolute ? 0 : 1,
          episode,
        ]);
      await db.query(
        "INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,nzo_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)",
        [id, requestId, integration, library, id, `/downloads/foxytail-${id}`],
      );
      const action = `/api/v1/integrations/${integration}/action`;
      expect(
        (
          await page.request.post(action, {
            headers,
            data: { action: "import", nzo_id: id, library_id: library },
          })
        ).status(),
      ).toBe(200);
      const detail = async () =>
        await (await page.request.get(`/api/v1/requests/${requestId}`)).json();
      await expect
        .poll(async () => (await detail()).request.status, { timeout: 60000 })
        .toBe("needs_attention");
      expect((await detail()).request.reason).toBe("import_identity_review");
      await openDownloads(page, integration!);
      await page.getByRole("button", { name: "History", exact: true }).click();
      const row = page
        .locator("li")
        .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      await row.getByRole("button", { name: "Review import", exact: true }).click();
      const review = page.getByRole("dialog", { name: "Review import", exact: true });
      await expect(
        review.getByLabel(absolute ? "Absolute episodes" : "Episodes", { exact: true }),
      ).toHaveValue(episodes.join(","));
      if (!absolute) await expect(review.getByLabel("Season", { exact: true })).toHaveValue("1");
      const confirmation = review.getByRole("checkbox", {
        name: "These files match the requested episodes",
        exact: true,
      });
      await expect(confirmation).not.toBeChecked();
      await expect(
        review.getByRole("button", { name: "Import files", exact: true }),
      ).toBeDisabled();
      await expect
        .poll(() =>
          review.locator(".import-review").evaluate((node) => node.scrollWidth <= node.clientWidth),
        )
        .toBe(true);
      await review.screenshot({ path: testInfo.outputPath("episode-review.png") });
      await expect(stat(destination)).rejects.toMatchObject({ code: "ENOENT" });
      await confirmation.check();
      const submitted = page.waitForResponse(
        (response) => response.url().endsWith(action) && response.request().method() === "POST",
      );
      await review.getByRole("button", { name: "Import files", exact: true }).click();
      expect((await submitted).status()).toBe(200);
      await expect
        .poll(async () => (await detail()).request.status, { timeout: 60000 })
        .toBe("available");
      const mapping = await db.query<{ item_id: string }>(
        "SELECT item_id FROM request_episode_items WHERE request_id=$1 ORDER BY episode",
        [requestId],
      );
      expect(mapping.rows).toHaveLength(2);
      expect(mapping.rows[0]!.item_id).toBeTruthy();
      expect(mapping.rows[0]!.item_id).toBe(mapping.rows[1]!.item_id);
      const imported = await db.query<{ destination: string }>(
        "SELECT destination FROM import_journal WHERE acquisition_id=$1 AND asset_kind='media'",
        [id],
      );
      expect(imported.rows).toHaveLength(1);
      expect(path.basename(imported.rows[0]!.destination)).toContain(
        absolute ? " - E012-E013" : " - S01E01-E02",
      );
      expect(await readFile(imported.rows[0]!.destination)).toEqual(await readFile(source));
      await page.getByRole("button", { name: "Library", exact: true }).click();
      await page.getByRole("button", { name: "Refresh", exact: true }).click();
      await chooseLibrary(page, library);
      await expect(page.locator("article")).toHaveCount(1);
      await page.getByRole("button", { name: "Episodes", exact: true }).click();
      await page.getByRole("button", { name: "Play next", exact: true }).click();
      await expect
        .poll(
          () => page.locator("video").evaluate((node) => (node as HTMLVideoElement).currentTime),
          { timeout: 65000 },
        )
        .toBeGreaterThan(0.1);
      await page.getByRole("button", { name: "Close player", exact: true }).click();
    } finally {
      try {
        if (integration && connected)
          await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [integration]);
      } finally {
        await Promise.all([db.end(), service.close()]);
      }
    }
  });
}
