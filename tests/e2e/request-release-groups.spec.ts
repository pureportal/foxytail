import { test, expect, nowPlaying, openScreen, enterCredentials } from "./fixtures";
import { providerCacheSignature } from "../fixtures/provider-cache";
import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { mkdir, rename } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";
import pg from "pg";
import type { Job } from "@foxytail/contracts";
import { sectionFolder } from "../support/library-sections";

test("album requests require one complete edition and recover playable catalog tracks", async ({
  page,
}, testInfo) => {
  test.setTimeout(240000);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  expect(schema).toMatch(/^e2e_[a-f0-9]{16}$/);
  const root = path.resolve("data", schema, `release-groups-${randomUUID()}`);
  const folder = sectionFolder(root, "music");
  const group = randomUUID();
  const editions = [randomUUID(), randomUUID()];
  const title = `Catalog album ${randomUUID()}`;
  const file = path.join(folder, "edition-b-first.flac");
  const execute = promisify(execFile);
  const track = async (name: string, release: string, position: string) => {
    await execute(
      process.env.MEDIA_FFMPEG ?? "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        path.resolve("data", schema, "music", "track.flac"),
        "-map_metadata",
        "-1",
        "-c:a",
        "copy",
        "-metadata",
        `TITLE=${name}`,
        "-metadata",
        `ALBUM=${title}`,
        "-metadata",
        "ARTIST=Catalog artist",
        "-metadata",
        `MUSICBRAINZ_RELEASEGROUPID=${group}`,
        "-metadata",
        `MUSICBRAINZ_ALBUMID=${release}`,
        "-metadata",
        `MUSICBRAINZ_TRACKID=${randomUUID()}`,
        "-metadata",
        "DISCNUMBER=1/1",
        "-metadata",
        `TRACKNUMBER=${position}`,
        path.join(folder, `${name}.flac`),
      ],
      { windowsHide: true, timeout: 15000 },
    );
  };
  await mkdir(folder, { recursive: true });
  await track("edition-a-first", editions[0]!, "1/2");
  await track("edition-b-second", editions[1]!, "2/2");
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  try {
    await db.connect();
    await page.goto("/");
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const integration = (
      await db.query(
        `INSERT INTO ${schema}.integrations(id,kind,name,base_url,encrypted_secret,options) VALUES(gen_random_uuid(),'musicbrainz','Catalog album fixture','https://musicbrainz.org','unused controlled cache',$1) RETURNING id`,
        [{ cache_ttl_seconds: 3600, contact: "fixture@example.invalid" }],
      )
    ).rows[0].id;
    const reference = { entity: "release-group", id: group, locale: "en" };
    await db.query(
      `INSERT INTO ${schema}.provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'release-group',$2,'en',$3,now()+interval '1 hour',$4)`,
      [
        integration,
        group,
        {
          provider: "musicbrainz",
          reference,
          fields: { title },
          external_ids: { "musicbrainz:release-group": { entity: "release-group", id: group } },
          fetched_at: new Date().toISOString(),
          attribution: "MusicBrainz",
        },
        await providerCacheSignature(db, schema, integration),
      ],
    );
    const libraryResponse = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: title, roots: [{ folder: root }] },
    });
    expect(libraryResponse.status()).toBe(201);
    const library = (await libraryResponse.json()).id;
    const created = await page.request.post("/api/v1/requests/from-provider", {
      headers,
      data: { integrationId: integration, reference, kind: "music" },
    });
    expect(created.status()).toBe(202);
    const operation = (await created.json()).id;
    const resolution = async (): Promise<Job> => {
      const response = await page.request.get(`/api/v1/jobs/${operation}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    await expect
      .poll(
        async () => {
          const job = await resolution();
          return job.status === "failed" ? `failed: ${job.error?.reason}` : job.status;
        },
        { timeout: 30000 },
      )
      .toBe("completed");
    const resolved = await resolution();
    if (resolved.result?.type !== "request")
      throw new Error("Request resolution returned no request");
    const request = resolved.result.request.id;
    const detail = async () => {
      const response = await page.request.get(`/api/v1/requests/${request}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    await expect.poll(async () => (await detail()).items.length).toBe(1);
    expect((await detail()).request.status).toBe("monitoring");
    await openScreen(page, "Requests");
    const row = page.locator(`li[data-request-id="${request}"]`);
    await expect(row.getByRole("heading", { name: title, exact: true })).toBeVisible();
    await track("edition-b-first", editions[1]!, "1/2");
    const scan = async () => {
      const response = await page.request.post(`/api/v1/libraries/${library}/scan`, { headers });
      expect(response.ok()).toBeTruthy();
    };
    await scan();
    await expect
      .poll(async () => (await detail()).request.status, { timeout: 60000 })
      .toBe("available");
    expect((await detail()).items).toHaveLength(2);
    await page.getByRole("button", { name: "Refresh requests", exact: true }).click();
    await expect(row).toBeHidden();
    await page
      .getByRole("group", { name: "Quick filters", exact: true })
      .getByRole("button", { name: /^Available/ })
      .click();
    await expect(row.getByRole("button", { name: "Open album", exact: true })).toBeVisible();
    await rename(file, file + ".hidden");
    await scan();
    await expect
      .poll(async () => (await detail()).request.reason, { timeout: 20000 })
      .toBe("catalog_media_unavailable");
    await page.getByRole("button", { name: "Refresh requests", exact: true }).click();
    await expect(row.getByText("Media unavailable", { exact: true })).toBeVisible();
    await rename(file + ".hidden", file);
    await scan();
    await expect
      .poll(async () => (await detail()).request.status, { timeout: 60000 })
      .toBe("available");
    await row.getByRole("button", { name: "Open album", exact: true }).click();
    await expect(page.getByRole("heading", { level: 2, name: title, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Play album", exact: true }).click();
    await expect
      .poll(() =>
        nowPlaying(page, "edition-b-first")
          .locator("audio")
          .evaluate((audio: HTMLAudioElement) => audio.currentTime),
      )
      .toBeGreaterThan(0);
    expect(
      (await db.query(`SELECT count(*) FROM ${schema}.acquisitions WHERE request_id=$1`, [request]))
        .rows[0].count,
    ).toBe("0");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBeTruthy();
    await page.screenshot({
      path: testInfo.outputPath("release-group-playback.png"),
      fullPage: true,
    });
  } finally {
    await db.end();
  }
});
