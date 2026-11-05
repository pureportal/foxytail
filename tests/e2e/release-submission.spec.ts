import { test, expect, openDownloads, openScreen, openRequestForm } from "./fixtures";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { newznabFixture } from "../fixtures/newznab";
import { submissionDownloader } from "../fixtures/submission-downloader";
import { submittedDownload } from "../fixtures/submissions";

test("release submission resumes after navigation, cancels retrieval, and queues uploads without downloader availability", async ({
  page,
}) => {
  test.setTimeout(150000);
  const title = `Durable submission ${randomUUID()}`;
  const nzb = await readFile("crates/server/tests/fixtures/valid.nzb", "utf8");
  const indexer = await newznabFixture(title, nzb);
  const downloader = await submissionDownloader();
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  const root = path.resolve(
    "data",
    process.env.MEDIA_DB_SCHEMA!,
    `submission-library-${randomUUID()}`,
  );
  const incoming = path.resolve(
    "data",
    process.env.MEDIA_DB_SCHEMA!,
    `submission-incoming-${randomUUID()}`,
  );
  await mkdir(root);
  await mkdir(incoming);
  let indexerId: string | undefined;
  let downloaderId: string | undefined;
  let held = false;
  const capacity = `foxytail:${process.env.MEDIA_DB_SCHEMA}:Control`;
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
    const create = async (kind: string, url: string, secret: string, options: unknown = {}) => {
      const response = await page.request.post("/api/v1/integrations", {
        headers,
        data: { kind, name: title, base_url: url, secret, options },
      });
      expect(response.status()).toBe(200);
      return (await response.json()).id as string;
    };
    indexerId = await create("newznab", indexer.url, indexer.secret);
    downloaderId = await create("sabnzbd", downloader.url, downloader.secret, {
      download_path: { remote_root: "/downloads", local_root: incoming },
    });
    const library = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: title, managed: true, folders: [{ kind: "music", path: root }] },
    });
    expect(library.status()).toBe(200);
    const libraryId = (await library.json()).id;
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill(title);
    await requestForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("music");
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await row.getByRole("button", { name: "Find releases", exact: true }).click();
    const requestId = await row.getAttribute("data-request-id");
    expect(requestId).toMatch(/^[a-f0-9-]{36}$/);
    const review = page.getByRole("region", { name: `Releases for ${title}`, exact: true });
    await review.getByRole("combobox", { name: "Indexer", exact: true }).selectOption(indexerId);
    await review.getByRole("combobox", { name: "Format", exact: true }).selectOption("flac");
    await review.getByRole("button", { name: "Search releases", exact: true }).click();
    const candidate = review
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: `${title}.FLAC-TEST`, exact: true }) });
    await candidate.getByRole("button", { name: "Select release", exact: true }).click();
    await review
      .getByRole("combobox", { name: "Downloader", exact: true })
      .selectOption(downloaderId);
    await review
      .getByRole("combobox", { name: "Import library", exact: true })
      .selectOption(libraryId);
    indexer.pauseRetrieval();
    const acceptance = page.waitForResponse(
      (response) => response.url().endsWith("/submit") && response.request().method() === "POST",
    );
    await review.getByRole("button", { name: "Download release", exact: true }).click();
    const accepted = await acceptance;
    expect(accepted.status()).toBe(202);
    const operation = (await accepted.json()).id;
    await expect.poll(() => indexer.stats().grabs, { timeout: 20000 }).toBe(1);
    const releaseDialog = page.getByRole("dialog", { name: `Releases for ${title}`, exact: true });
    await releaseDialog.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Library", exact: true }).click();
    await openScreen(page, "Requests");
    await expect(row.getByText("Sending to downloader", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Find releases", exact: true }).click();
    await review.getByRole("button", { name: "Cancel submission", exact: true }).click();
    await expect
      .poll(
        async () =>
          (await (await page.request.get(`/api/v1/provider-operations/${operation}`)).json()).state,
      )
      .toBe("cancelled");
    indexer.resumeRetrieval();
    await expect(row.getByText("Ready for a release", { exact: true })).toBeVisible();
    expect(downloader.posts()).toBe(0);
    await releaseDialog.getByRole("button", { name: "Close", exact: true }).click();
    await db.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [capacity]);
    held = true;
    await openDownloads(page, downloaderId);
    const upload = async () => {
      await page.getByRole("button", { name: "Upload NZB", exact: true }).click();
      await page.getByRole("combobox", { name: "Request", exact: true }).selectOption(requestId!);
      await page
        .getByRole("combobox", { name: "Import library", exact: true })
        .selectOption(libraryId);
      await page.getByLabel("NZB file", { exact: true }).setInputFiles({
        name: "Queued.nzb",
        mimeType: "application/x-nzb",
        buffer: Buffer.from(nzb),
      });
      const queued = page.waitForResponse((response) =>
        response.url().endsWith(`/integrations/${downloaderId}/action`),
      );
      await page.getByRole("button", { name: "Submit NZB", exact: true }).click();
      const response = await queued;
      expect(response.status()).toBe(202);
      return (await response.json()).acquisition_id as string;
    };
    const cancelled = await upload();
    const download = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(download.getByText("Queued", { exact: true })).toBeVisible();
    await download.getByRole("button", { name: "Cancel submission", exact: true }).click();
    await expect(download).toHaveCount(0);
    expect(downloader.posts()).toBe(0);
    const cancelledState = await (
      await page.request.get(`/api/v1/acquisitions/${cancelled}/submission`)
    ).json();
    expect(cancelledState.status).toBe("cancelled");
    await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [capacity]);
    held = false;
    const resumed = await upload();
    const submitted = await submittedDownload(page.request, resumed);
    expect(submitted.request_id).toBe(requestId);
    expect(downloader.posts()).toBe(1);
    await expect(
      download.getByRole("button", { name: "Pause download", exact: true }),
    ).toBeVisible();
    await downloader.close();
    await db.query("UPDATE acquisitions SET last_seen_at=now()-interval '2 minutes' WHERE id=$1", [
      resumed,
    ]);
    await page.getByRole("button", { name: "Refresh downloads", exact: true }).click();
    await expect(download.getByText("Status unavailable", { exact: true })).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    if (held) await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [capacity]);
    if (indexerId) await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [indexerId]);
    if (downloaderId)
      await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [downloaderId]);
    await db.end();
    await indexer.close();
    await downloader.close();
  }
});
