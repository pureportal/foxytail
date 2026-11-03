import { test, expect, openScreen } from "./fixtures";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { automaticDownloadFixture } from "../fixtures/automatic-download";

for (const unconfirmed of [false, true])
  test(
    unconfirmed
      ? "unconfirmed automatic releases stay in review and schedule conflicts preserve edits"
      : "automatic release scheduling imports verified media and plays it",
    async ({ page }, testInfo) => {
      test.setTimeout(180000);
      const title = `Automatic movie ${randomUUID()}`;
      const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
      const incoming = path.join(data, `automatic-incoming-${randomUUID()}`),
        root = path.join(data, `automatic-library-${randomUUID()}`);
      await mkdir(incoming);
      await mkdir(root);
      const source = path.join(data, "movies", "Synthetic Movie.mp4");
      const fixture = await automaticDownloadFixture(title, incoming, source);
      fixture.setUnconfirmed(unconfirmed);
      const db = new pg.Client({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        database: process.env.DB_NAME,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
      });
      let integration: string | undefined, downloader: string | undefined;
      try {
        await db.connect();
        await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA!}",public`);
        await page.goto("/");
        await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
        await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
        await page.getByRole("button", { name: "Sign in", exact: true }).click();
        await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
        const identity = await (await page.request.get("/api/v1/auth/me")).json();
        const headers = { "X-CSRF-Token": identity.csrf };
        const create = async (route: string, body: unknown) => {
          const response = await page.request.post(`/api/v1/${route}`, { headers, data: body });
          expect(response.status()).toBe(200);
          return response.json();
        };
        integration = (
          await create("integrations", {
            kind: "newznab",
            name: title,
            base_url: fixture.indexer,
            secret: fixture.secret,
          })
        ).id;
        downloader = (
          await create("integrations", {
            kind: "sabnzbd",
            name: title,
            base_url: fixture.downloader,
            secret: fixture.secret,
            options: { download_path: { remote_root: "/downloads", local_root: incoming } },
          })
        ).id;
        const library = (
          await create("libraries", {
            name: title,
            managed: true,
            folders: [{ kind: "movie", path: root }],
          })
        ).id;
        const request = (await create("requests", { kind: "movie", title })).id;
        const metadata = {
          provider: "tmdb",
          reference: { entity: "movie", id: fixture.identity.tmdb, locale: "en-US" },
          fields: { title },
          external_ids: {
            "imdb:movie": { entity: "movie", id: fixture.identity.imdb },
            "tmdb:movie": { entity: "movie", id: fixture.identity.tmdb },
          },
          fetched_at: new Date().toISOString(),
          attribution: "TMDB fixture",
        };
        await db.query("UPDATE requests SET source_metadata=$2 WHERE id=$1", [request, metadata]);
        await openScreen(page, "Requests");
        const row = page.locator(`li[data-request-id="${request}"]`);
        await row.getByRole("button", { name: "Find releases", exact: true }).click();
        const review = page.getByRole("region", { name: `Releases for ${title}`, exact: true });
        await review
          .getByRole("combobox", { name: "Indexer", exact: true })
          .selectOption(integration!);
        await review
          .getByRole("combobox", { name: "Format", exact: true })
          .selectOption("video1080p");
        await review.getByText("Preferences", { exact: true }).click();
        await review.getByLabel("Minimum size (MiB)", { exact: true }).fill("0.001");
        await review.getByLabel("Preferred groups", { exact: true }).fill("TEAM");
        await review.getByText("Search schedule", { exact: true }).click();
        await review.getByLabel("Repeat search", { exact: true }).check();
        await review
          .getByLabel("Download matching releases automatically", { exact: true })
          .check();
        await review
          .getByRole("combobox", { name: "Automatic downloader", exact: true })
          .selectOption(downloader!);
        await review
          .getByRole("combobox", { name: "Automatic import library", exact: true })
          .selectOption(library);
        const saved = page.waitForResponse(
          (response) =>
            response.url().endsWith("/search-monitor") && response.request().method() === "PUT",
        );
        await review.getByRole("button", { name: "Save search schedule", exact: true }).click();
        expect((await saved).status()).toBe(200);
        const detail = async () =>
          (await (await page.request.get(`/api/v1/requests/${request}`)).json()).request;
        if (unconfirmed) {
          await expect
            .poll(
              async () =>
                (
                  await (
                    await page.request.get(`/api/v1/requests/${request}/search-monitor`)
                  ).json()
                ).last_error,
              { timeout: 20000 },
            )
            .toBe("automatic_identity_review");
          expect(fixture.stats()).toEqual({ searches: 1, grabs: 0, submissions: 0, errors: [] });
          await review.getByLabel("Interval (minutes)", { exact: true }).fill("15");
          await db.query(
            "UPDATE request_search_monitors SET generation=$2,interval_seconds=600 WHERE request_id=$1",
            [request, randomUUID()],
          );
          await expect(
            review.getByRole("button", { name: "Keep my changes", exact: true }),
          ).toBeVisible({ timeout: 10000 });
          await expect(review.getByLabel("Interval (minutes)", { exact: true })).toHaveValue("15");
          await review.getByRole("button", { name: "Keep my changes", exact: true }).click();
          await expect(
            review.getByRole("button", { name: "Save search schedule", exact: true }),
          ).toBeEnabled();
          await review.getByRole("button", { name: "Save search schedule", exact: true }).click();
          await expect
            .poll(
              async () =>
                (
                  await (
                    await page.request.get(`/api/v1/requests/${request}/search-monitor`)
                  ).json()
                ).interval_seconds,
            )
            .toBe(900);
          await page.setViewportSize({ width: 390, height: 844 });
          await page.screenshot({
            path: testInfo.outputPath("automatic-schedule-mobile.png"),
            fullPage: true,
          });
          expect(
            await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          ).toBe(true);
          await page
            .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
            .getByRole("button", { name: "Close", exact: true })
            .click();
          await row
            .getByRole("button", { name: "Disable automatic downloads", exact: true })
            .click();
          await expect.poll(async () => (await detail()).automatic_acquisition).toBe(false);
          const monitor = await (
            await page.request.get(`/api/v1/requests/${request}/search-monitor`)
          ).json();
          expect(monitor.enabled).toBe(true);
          expect(monitor.automatic).toBeNull();
          expect(fixture.stats().submissions).toBe(0);
        } else {
          await expect
            .poll(async () => (await detail()).status, { timeout: 60000 })
            .toBe("available");
          expect(fixture.stats()).toEqual({ searches: 1, grabs: 1, submissions: 1, errors: [] });
          await row.getByRole("button", { name: "View media", exact: true }).click();
          await row.getByRole("button", { name: "Play", exact: true }).click();
          await expect
            .poll(() =>
              page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime),
            )
            .toBeGreaterThan(0);
          const files = await db.query(
            "SELECT f.path FROM media_files f JOIN items i ON i.id=f.item_id WHERE i.library_id=$1 AND f.available",
            [library],
          );
          expect(files.rows).toHaveLength(1);
          const hash = (value: Buffer) => createHash("sha256").update(value).digest("hex");
          expect(hash(await readFile(files.rows[0].path))).toBe(hash(await readFile(source)));
          await page.screenshot({
            path: testInfo.outputPath("automatic-playback.png"),
            fullPage: true,
          });
        }
      } finally {
        for (const id of [integration, downloader])
          if (id) await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [id]);
        await db.end();
        await fixture.close();
      }
    },
  );
