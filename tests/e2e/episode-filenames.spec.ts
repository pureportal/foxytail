import { test, expect, openDownloads, browseLibrary, enterCredentials } from "./fixtures";
import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, stat } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { completedDownload } from "../fixtures/completed-download";
import { sectionFolder } from "../support/library-sections";

for (const kind of ["series", "anime"] as const) {
  test(`${kind} filename coverage requires confirmation and imports one playable multi-episode file`, async ({
    page,
  }, testInfo) => {
    test.setTimeout(240000);
    const requestId = randomUUID();
    const title = `Filename ${kind} ${requestId}`;
    const absolute = kind === "anime";
    if (absolute) await page.setViewportSize({ width: 390, height: 844 });
    const episodes = absolute ? [12, 13] : [1, 2];
    const filename = absolute ? "Anime - 012-013 [1080p].mp4" : "Series.S01E01E02.mp4";
    const db = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
    const root = path.join(data, `episode-library-${requestId}`);
    const original = path.join(data, "movies", "Synthetic Movie.mp4");
    await mkdir(root);
    let service: Awaited<ReturnType<typeof completedDownload>> | undefined;
    try {
      await page.goto("/");
      await enterCredentials(page);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
      const identity = await (await page.request.get("/api/v1/me")).json();
      const headers = { "X-CSRF-Token": identity.csrf };
      const createdLibrary = await page.request.post("/api/v1/libraries", {
        headers,
        data: { name: title, roots: [{ folder: root }] },
      });
      expect(createdLibrary.status()).toBe(201);
      const library = (await createdLibrary.json()).id;
      service = await completedDownload(page.request, headers);
      const { id } = service;
      const destination = path.join(
        sectionFolder(root, kind),
        path.basename(service.directory),
        filename,
      );
      await copyFile(original, path.join(service.directory, filename));
      await db.connect();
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
          identity.profileId,
          kind,
          title,
          absolute ? { type: "title" } : { type: "season", season: 1 },
          snapshot,
        ],
      );
      await db.query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)", [
        requestId,
        identity.profileId,
      ]);
      for (const episode of episodes)
        await db.query("INSERT INTO request_episodes(request_id,season,episode) VALUES($1,$2,$3)", [
          requestId,
          absolute ? 0 : 1,
          episode,
        ]);
      await db.query(
        "INSERT INTO acquisitions(id,request_id,library_id,fingerprint,download_id,status,source_directory) VALUES($1,$2,$3,$4,$4,'validating',$5)",
        [id, requestId, library, id, service.directory],
      );
      const action = "/api/v1/downloads/control";
      expect(
        (
          await page.request.post(action, {
            headers,
            data: { action: "import", downloadId: id },
          })
        ).status(),
      ).toBe(200);
      const detail = async () =>
        await (await page.request.get(`/api/v1/requests/${requestId}`)).json();
      await expect
        .poll(async () => (await detail()).request.status, { timeout: 60000 })
        .toBe("needs_attention");
      expect((await detail()).request.reason).toBe("import_identity_review");
      await openDownloads(page);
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
      expect(await readFile(imported.rows[0]!.destination)).toEqual(await readFile(original));
      await browseLibrary(page, "Series", library);
      const posters = page.getByRole("list", { name: "Series", exact: true }).getByRole("listitem");
      await expect(posters).toHaveCount(1);
      await posters.locator(".media-poster-button").click();
      await page.getByRole("button", { name: "Play next", exact: true }).click();
      await expect
        .poll(
          () => page.locator("video").evaluate((node) => (node as HTMLVideoElement).currentTime),
          { timeout: 65000 },
        )
        .toBeGreaterThan(0.1);
      await page.getByRole("button", { name: "Close player", exact: true }).click();
    } finally {
      await Promise.all([db.end(), service?.close()]);
    }
  });
}
