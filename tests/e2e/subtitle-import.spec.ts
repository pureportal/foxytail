import {
  test,
  expect,
  openDownloads,
  openPlayerTracks,
  playFromLibrary,
  subtitleChoices,
} from "./fixtures";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, copyFile, readFile, realpath, writeFile, stat } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { completedDownload } from "../fixtures/completed-download";

test("import review copies selected video captions and plays their original cues", async ({
  page,
}) => {
  test.setTimeout(240000);
  const id = randomUUID();
  const requestId = randomUUID();
  const title = `Caption acquisition ${id}`;
  const service = await completedDownload(id);
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const incoming = path.join(data, `captions-incoming-${id}`);
  const root = path.join(data, `captions-library-${id}`);
  const source = path.join(incoming, `foxytail-${id}`);
  const filename = "Acquired Video.mp4";
  const caption = "Acquired Video.en.forced.srt";
  await mkdir(source, { recursive: true });
  await mkdir(root);
  await copyFile(path.join(data, "movies", "Synthetic Movie.mp4"), path.join(source, filename));
  await copyFile(path.join(source, filename), path.join(source, "Other Video.mp4"));
  const text = "1\n00:00:00,000 --> 00:00:12,000\nAcquired subtitle\n";
  await writeFile(path.join(source, caption), text);
  await writeFile(path.join(source, "Other Video.en.srt"), text);
  await writeFile(path.join(source, "Orphan.srt"), text);
  await writeFile(path.join(source, "Acquired Video.ja.ass"), "[Script Info]\n");
  await writeFile(path.join(source, "Acquired Video.font.ttf"), "Untrusted font");
  let integration: string | undefined;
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
      data: {
        name: "Acquired caption library",
        managed: true,
        folders: [{ kind: "movie", path: root }],
      },
    });
    expect(createdLibrary.status()).toBe(200);
    const library = (await createdLibrary.json()).id;
    const createdIntegration = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        name: "Completed caption download",
        kind: "sabnzbd",
        base_url: service.url,
        secret: service.secret,
        options: { download_path: { remote_root: "/downloads", local_root: incoming } },
      },
    });
    expect(createdIntegration.status()).toBe(200);
    integration = (await createdIntegration.json()).id;
    await db.connect();
    expect(process.env.MEDIA_DB_SCHEMA).toMatch(/^e2e_[a-f0-9]{16}$/);
    await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA}"`);
    const snapshot = {
      provider: "tmdb",
      reference: { entity: "movie", id: "314159", locale: "en-US" },
      fields: { title },
      external_ids: { "tmdb:movie": { entity: "movie", id: "314159" } },
      fetched_at: new Date().toISOString(),
      attribution: "TMDB",
    };
    await db.query(
      "INSERT INTO requests(id,profile_id,kind,title,status,source_metadata) VALUES($1,$2,'movie',$3,'validating',$4)",
      [requestId, identity.profile_id, title, snapshot],
    );
    await db.query("INSERT INTO request_interests(request_id,profile_id) VALUES($1,$2)", [
      requestId,
      identity.profile_id,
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
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/requests/${requestId}`)).json()).request.status,
        { timeout: 60000 },
      )
      .toBe("needs_attention");
    expect(
      (await (await page.request.get(`/api/v1/requests/${requestId}`)).json()).request.reason,
    ).toBe("import_identity_review");
    await openDownloads(page, integration!);
    await page.getByRole("button", { name: "History", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await row.getByRole("button", { name: "Review import", exact: true }).click();
    const review = page.getByRole("dialog", { name: "Review import", exact: true });
    await expect(review.getByText(caption, { exact: true })).toBeVisible();
    await expect(review.getByText("Other Video.en.srt", { exact: true })).toBeVisible();
    await expect(review.getByText("Orphan.srt", { exact: true })).toHaveCount(0);
    await review.getByRole("checkbox", { name: "Other Video.mp4", exact: true }).uncheck();
    await review
      .getByRole("checkbox", { name: "These files match the requested title", exact: true })
      .check();
    const submitted = page.waitForResponse(
      (response) => response.url().endsWith(action) && response.request().method() === "POST",
    );
    await review.getByRole("button", { name: "Import files", exact: true }).click();
    expect((await submitted).status()).toBe(200);
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/requests/${requestId}`)).json()).request.status,
        { timeout: 60000 },
      )
      .toBe("available");
    const detail = await (await page.request.get(`/api/v1/requests/${requestId}`)).json();
    expect(detail.items).toHaveLength(1);
    const folder = path.join(root, `${title} [tmdbid=314159]`);
    const imported = await db.query(
      "SELECT source,destination FROM import_journal WHERE acquisition_id=$1",
      [id],
    );
    expect(imported.rows.map((row) => path.basename(row.source)).toSorted()).toEqual(
      [caption, filename].toSorted(),
    );
    for (const row of imported.rows) {
      expect(path.dirname(row.destination).replace(/^\\\\\?\\/, "")).toBe(await realpath(folder));
      expect(path.basename(row.destination)).toMatch(/^Caption acquisition .* \[tmdbid=314159\]/);
      const original = await readFile(row.source);
      const copied = await readFile(row.destination);
      expect(createHash("sha256").update(copied).digest("hex")).toBe(
        createHash("sha256").update(original).digest("hex"),
      );
    }
    await expect(stat(path.join(root, `foxytail-${id}`))).rejects.toMatchObject({ code: "ENOENT" });
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await page.getByLabel("Search", { exact: true }).fill(title);
    await expect(page.locator("article")).toHaveCount(1);
    await playFromLibrary(page, page.locator("article"));
    const dialog = page.getByRole("main", { name: "Video player" });
    await openPlayerTracks(dialog);
    const subtitles = subtitleChoices(dialog).getByRole("radio", { name: "Off", exact: true });
    await expect(subtitles).toBeEnabled({ timeout: 65000 });
    await subtitleChoices(dialog)
      .getByRole("radio", { name: /\.en\.forced\.srt/ })
      .click();
    await expect(subtitles).toBeEnabled({ timeout: 65000 });
    await expect
      .poll(
        () =>
          page.locator("video").evaluate((node) => {
            const video = node as HTMLVideoElement;
            return {
              caption: (video.textTracks[0]?.cues?.[0] as VTTCue | undefined)?.text,
              playing: video.currentTime > 0.1,
            };
          }),
        { timeout: 15000 },
      )
      .toEqual({ caption: "Acquired subtitle", playing: true });
    await dialog.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  } finally {
    if (integration) {
      const identity = await (await page.request.get("/api/v1/auth/me")).json();
      expect(
        (
          await page.request.patch(`/api/v1/integrations/${integration}`, {
            headers: { "X-CSRF-Token": identity.csrf },
            data: { enabled: false },
          })
        ).status(),
      ).toBe(204);
    }
    await db.end();
    await service.close();
  }
});
