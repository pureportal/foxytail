import { test, expect, openScreen } from "./fixtures";
import { randomUUID, createHash } from "node:crypto";
import { copyFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { sectionFolder } from "../support/library-sections";

test("library scans fulfill existing requests, recover missing media and play original files", async ({
  page,
}, testInfo) => {
  test.setTimeout(300000);
  const title = `Catalog movie ${randomUUID()}`;
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const root = path.join(data, `catalog-${randomUUID()}`);
  const folder = sectionFolder(root, "movie");
  const source = path.join(data, "movies", "Synthetic Movie.mp4");
  const file = path.join(folder, "movie.mp4");
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await mkdir(folder, { recursive: true });
  await copyFile(source, file);
  await writeFile(
    path.join(folder, "movie.nfo"),
    `<movie><title>${title}</title><uniqueid type="tmdb">987654321</uniqueid></movie>`,
  );
  try {
    await db.connect();
    await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA!}",public`);
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const created = await page.request.post("/api/v1/requests", {
      headers,
      data: { kind: "movie", title },
    });
    expect(created.status()).toBe(200);
    const request = (await created.json()).id;
    const patch = {
      provider: "tmdb",
      reference: { entity: "movie", id: "987654321", locale: "en-US" },
      fields: { title },
      external_ids: { "tmdb:movie": { entity: "movie", id: "987654321" } },
      fetched_at: new Date().toISOString(),
      attribution: "Catalog test",
    };
    await db.query("UPDATE requests SET source_metadata=$2 WHERE id=$1", [request, patch]);
    const libraryResponse = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: title, roots: [{ folder: root }] },
    });
    expect(libraryResponse.status()).toBe(200);
    const library = (await libraryResponse.json()).id;
    const detail = async () => {
      const response = await page.request.get(`/api/v1/requests/${request}`);
      expect(response.status()).toBe(200);
      return response.json();
    };
    await openScreen(page, "Requests");
    const row = page.locator(`li[data-request-id="${request}"]`);
    await expect
      .poll(async () => (await detail()).request.status, { timeout: 60000 })
      .toBe("available");
    await page
      .getByRole("group", { name: "Quick filters", exact: true })
      .getByRole("button", { name: /^Available/ })
      .click();
    await expect(row.getByRole("button", { name: "View media", exact: true })).toBeVisible();
    expect((await detail()).items).toHaveLength(1);
    await rename(file, file + ".hidden");
    expect(
      (await page.request.post(`/api/v1/libraries/${library}/scan`, { headers })).ok(),
    ).toBeTruthy();
    await expect
      .poll(async () => (await detail()).request.reason, { timeout: 20000 })
      .toBe("catalog_media_unavailable");
    await expect(row.getByText("Media unavailable", { exact: true })).toBeVisible();
    await rename(file + ".hidden", file);
    expect(
      (await page.request.post(`/api/v1/libraries/${library}/scan`, { headers })).ok(),
    ).toBeTruthy();
    await expect
      .poll(async () => (await detail()).request.status, { timeout: 120000 })
      .toBe("available");
    expect(
      (await db.query("SELECT count(*) FROM acquisitions WHERE request_id=$1", [request])).rows[0]
        .count,
    ).toBe("0");
    await row.getByRole("button", { name: "View media", exact: true }).click();
    await row.getByRole("button", { name: "Play", exact: true }).click();
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime))
      .toBeGreaterThan(0);
    const hash = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
    expect(hash(await readFile(file))).toBe(hash(await readFile(source)));
    await page.setViewportSize({ width: 390, height: 844 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBeTruthy();
    const styles = await page.getByRole("main", { name: "Video player" }).evaluate((dialog) => ({
      root: getComputedStyle(document.documentElement).fontFamily,
      body: getComputedStyle(document.body).fontFamily,
      dialog: getComputedStyle(dialog).fontFamily,
      radius: getComputedStyle(dialog).borderRadius,
      stylesheets: [...document.styleSheets].map((sheet) => sheet.href),
    }));
    await testInfo.attach("playback-styles", {
      body: JSON.stringify(styles),
      contentType: "application/json",
    });
    expect(styles.body).toContain("sans-serif");
    expect(styles.dialog).toBe(styles.body);
    expect(styles.radius).toBe("0px");
    await page.screenshot({
      path: testInfo.outputPath("catalog-request-playback.png"),
      fullPage: true,
    });
  } finally {
    await db.end();
  }
});
