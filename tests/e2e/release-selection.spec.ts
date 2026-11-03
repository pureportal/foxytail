import { test, expect, openScreen, openRequestForm } from "./fixtures";
import { randomUUID } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { completedDownload } from "../fixtures/completed-download";
import { newznabFixture } from "../fixtures/newznab";

test("saved release selections reject changed indexers and recover with a new search", async ({
  page,
}) => {
  const title = `Changed indexer album ${randomUUID()}`;
  const indexer = await newznabFixture(title, "<invalid/>");
  const downloader = await completedDownload(randomUUID());
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const root = path.join(data, `selection-library-${randomUUID()}`);
  const incoming = path.join(data, `selection-incoming-${randomUUID()}`);
  await mkdir(root);
  await mkdir(incoming);
  let integration: string | undefined;
  let service: string | undefined;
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
    const created = await page.request.post("/api/v1/integrations", {
      headers,
      data: { kind: "newznab", name: title, base_url: indexer.url, secret: indexer.secret },
    });
    expect(created.status()).toBe(200);
    integration = (await created.json()).id;
    const configured = await page.request.post("/api/v1/integrations", {
      headers,
      data: {
        kind: "sabnzbd",
        name: title,
        base_url: downloader.url,
        secret: downloader.secret,
        options: { download_path: { remote_root: "/downloads", local_root: incoming } },
      },
    });
    expect(configured.status()).toBe(200);
    service = (await configured.json()).id;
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
    const review = page.getByRole("region", { name: `Releases for ${title}`, exact: true });
    await review.getByRole("combobox", { name: "Indexer", exact: true }).selectOption(integration!);
    await review.getByRole("combobox", { name: "Format", exact: true }).selectOption("flac");
    await review.getByRole("button", { name: "Search releases", exact: true }).click();
    const candidate = review
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: `${title}.FLAC-TEST`, exact: true }) });
    await expect(candidate).toHaveCount(1);
    await candidate.getByRole("button", { name: "Select release", exact: true }).click();
    await review.getByRole("combobox", { name: "Downloader", exact: true }).selectOption(service!);
    await review
      .getByRole("combobox", { name: "Import library", exact: true })
      .selectOption(libraryId);
    await db.query("UPDATE integrations SET options=$2 WHERE id=$1", [
      integration,
      { changed: true },
    ]);
    const rejected = page.waitForResponse(
      (response) => response.url().endsWith("/submit") && response.request().method() === "POST",
    );
    await review.getByRole("button", { name: "Download release", exact: true }).click();
    expect((await rejected).status()).toBe(409);
    await expect(page.getByRole("alert")).toContainText(
      "The indexer changed. Search for releases again.",
    );
    expect(indexer.stats()).toEqual({ searches: 1, grabs: 0, errors: [] });
    await review.getByRole("button", { name: "Search releases", exact: true }).click();
    await expect.poll(() => indexer.stats().searches, { timeout: 20000 }).toBe(2);
    await expect(
      review.getByRole("button", { name: "Search releases", exact: true }),
    ).toBeEnabled();
    await expect(candidate).toHaveCount(1);
    await expect(page.getByRole("alert")).toHaveCount(0);
    expect(
      (
        await db.query(
          "SELECT count(*)::integer AS count FROM acquisitions WHERE release_id IN (SELECT c.id FROM release_candidates c JOIN release_searches s ON s.id=c.search_id WHERE s.indexer_id=$1)",
          [integration],
        )
      ).rows[0].count,
    ).toBe(0);
  } finally {
    if (integration)
      await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [integration]);
    if (service) await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [service]);
    await db.end();
    await indexer.close();
    await downloader.close();
  }
});
