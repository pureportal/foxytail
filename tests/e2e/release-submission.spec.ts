import {
  test,
  expect,
  openDownloads,
  openScreen,
  openRequestForm,
  enterCredentials,
} from "./fixtures";
import { randomUUID } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { newznabFixture } from "../fixtures/newznab";
import { newsServer } from "../fixtures/news-server";
import { submittedDownload } from "../fixtures/submissions";

test("release submission resumes after navigation, cancels retrieval, and queues uploads without downloader availability", async ({
  page,
}) => {
  test.setTimeout(150000);
  const title = `Durable submission ${randomUUID()}`;
  const downloader = await newsServer();
  downloader.hold(true);
  const nzb = downloader.publish([
    {
      name: "track.flac",
      content: await readFile(
        path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "music", "track.flac"),
      ),
    },
  ]);
  const indexer = await newznabFixture(title, nzb);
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
  await mkdir(root);
  let indexerId: string | undefined;
  let held = false;
  const capacity = `foxytail:${process.env.MEDIA_DB_SCHEMA}:Control`;
  try {
    await db.connect();
    await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA!}",public`);
    await page.goto("/");
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    const create = async (kind: string, url: string, secret: string, options: unknown = {}) => {
      const response = await page.request.post("/api/v1/integrations", {
        headers,
        data: { kind, name: title, baseUrl: url, secret, options },
      });
      expect(response.status()).toBe(201);
      return (await response.json()).id as string;
    };
    const configured = await page.request.put("/api/v1/settings/downloader", {
      headers,
      data: downloader.settings,
    });
    expect(configured.status()).toBe(200);
    const library = await page.request.post("/api/v1/libraries", {
      headers,
      data: { name: title, roots: [{ folder: root }] },
    });
    expect(library.status()).toBe(201);
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill(title);
    await requestForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("music");
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    const row = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(row.getByText("Waiting to search", { exact: true })).toBeVisible();
    indexerId = await create("newznab", indexer.url, indexer.secret);
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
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
    indexer.pauseRetrieval();
    const acceptance = page.waitForResponse(
      (response) =>
        response.url().endsWith("/download-release") && response.request().method() === "POST",
    );
    await review.getByRole("button", { name: "Download release", exact: true }).click();
    const accepted = await acceptance;
    expect(accepted.status()).toBe(202);
    const operation = (await accepted.json()).id;
    await expect.poll(() => indexer.stats().grabs, { timeout: 20000 }).toBe(1);
    const releaseDialog = page.getByRole("dialog", { name: `Releases for ${title}`, exact: true });
    await releaseDialog.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await openScreen(page, "Requests");
    await expect(row.getByText("Sending to downloader", { exact: true })).toBeVisible();
    await row.getByRole("button", { name: "Choose release", exact: true }).click();
    await review.getByRole("button", { name: "Cancel submission", exact: true }).click();
    await expect
      .poll(async () => (await (await page.request.get(`/api/v1/jobs/${operation}`)).json()).status)
      .toBe("cancelled");
    indexer.resumeRetrieval();
    await expect(row.getByText("Waiting to search", { exact: true })).toBeVisible();
    expect(downloader.requested).toEqual([]);
    await releaseDialog.getByRole("button", { name: "Close", exact: true }).click();
    await db.query("SELECT pg_advisory_lock(hashtextextended($1,0))", [capacity]);
    held = true;
    await openDownloads(page);
    const upload = async () => {
      await page.getByRole("button", { name: "Upload NZB", exact: true }).click();
      await page.getByRole("combobox", { name: "Request", exact: true }).selectOption(requestId!);
      await page.getByLabel("NZB file", { exact: true }).setInputFiles({
        name: "Queued.nzb",
        mimeType: "application/x-nzb",
        buffer: Buffer.from(nzb),
      });
      const queued = page.waitForResponse((response) =>
        response.url().endsWith("/api/v1/downloads/control"),
      );
      await page.getByRole("button", { name: "Submit NZB", exact: true }).click();
      const response = await queued;
      expect(response.status()).toBe(200);
      return (await response.json()).acquisitionId as string;
    };
    const cancelled = await upload();
    const download = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(download.getByText("Queued", { exact: true })).toBeVisible();
    await download.getByRole("button", { name: "Cancel submission", exact: true }).click();
    await expect(download).toHaveCount(0);
    expect(downloader.requested).toEqual([]);
    const cancelledState = await (
      await page.request.get(`/api/v1/acquisitions/${cancelled}/submission`)
    ).json();
    expect(cancelledState.status).toBe("cancelled");
    await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [capacity]);
    held = false;
    const resumed = await upload();
    const submitted = await submittedDownload(page.request, resumed);
    expect(submitted.requestId).toBe(requestId);
    await expect.poll(() => downloader.requested.length).toBeGreaterThan(0);
    await expect(
      download.getByRole("button", { name: "Pause download", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveCount(0);
  } finally {
    if (held) await db.query("SELECT pg_advisory_unlock(hashtextextended($1,0))", [capacity]);
    if (indexerId) await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [indexerId]);
    await db.end();
    await indexer.close();
    await downloader.close();
  }
});
