import { randomUUID } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { completedDownload } from "../fixtures/completed-download";
import { sectionFolder } from "../support/library-sections";
import { test, expect, openScreen, openRequestForm } from "./fixtures";

test("manual seasons retain their expected episodes through partial imports and original playback", async ({
  page,
}, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const headers = { "X-CSRF-Token": identity.csrf };
  const title = `Manual season ${randomUUID()}`;
  const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
  const root = path.join(data, `manual-season-${randomUUID()}`);
  const incoming = path.join(data, `manual-incoming-${randomUUID()}`);
  await mkdir(root);
  await mkdir(incoming);
  const libraryResponse = await page.request.post("/api/v1/libraries", {
    headers,
    data: { name: title, roots: [{ folder: root }] },
  });
  expect(libraryResponse.status()).toBe(200);
  const library = (await libraryResponse.json()).id;
  await openScreen(page, "Requests");
  const form = await openRequestForm(page);
  const seasonDraft = async () => {
    await form.getByLabel("Title", { exact: true }).fill(title);
    await form.getByRole("combobox", { name: "Type", exact: true }).selectOption("series");
    await form.getByRole("combobox", { name: "Scope", exact: true }).selectOption("season");
    await form.getByLabel("Season", { exact: true }).fill("0");
  };
  await seasonDraft();
  await expect(form.getByRole("button", { name: "Request", exact: true })).toBeDisabled();
  await form.getByLabel("Episodes", { exact: true }).fill("1-3,3");
  await expect(form.getByRole("alert")).toContainText("unique episode numbers");
  await expect(form.getByRole("button", { name: "Request", exact: true })).toBeDisabled();
  await form.getByLabel("Episodes", { exact: true }).fill("3, 1");
  const created = page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === "/api/v1/requests" &&
      response.request().method() === "POST",
  );
  await form.getByRole("button", { name: "Request", exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(200);
  const request = (await response.json()).id;
  const row = page.locator(`li[data-request-id="${request}"]`);
  await expect(row.getByText("Season 0", { exact: true })).toBeVisible();
  await row.getByRole("button", { name: "View episodes", exact: true }).click();
  const episodes = row.getByRole("region", { name: "Requested episodes" });
  await expect(episodes.getByRole("listitem")).toHaveCount(2);
  await expect(episodes.getByText("Missing", { exact: true })).toHaveCount(2);
  await openRequestForm(page);
  await seasonDraft();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("manual-season-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: testInfo.outputPath("manual-season-desktop.png"), fullPage: true });
  await form.getByLabel("Episodes", { exact: true }).fill("1-3");
  await form.getByRole("button", { name: "Request", exact: true }).click();
  await expect(form.getByRole("alert")).toContainText("different episode list");
  await expect(form.getByLabel("Episodes", { exact: true })).toHaveValue("1-3");
  const requestDialog = page.getByRole("dialog", { name: "Request a title", exact: true });
  await requestDialog.getByRole("button", { name: "Close", exact: true }).click();
  await requestDialog.getByRole("button", { name: "Discard changes", exact: true }).click();
  const db = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  const integrations: string[] = [];
  const services: Awaited<ReturnType<typeof completedDownload>>[] = [];
  const failures: unknown[] = [];
  await db.connect();
  try {
    expect(process.env.MEDIA_DB_SCHEMA).toMatch(/^e2e_[a-f0-9]{16}$/);
    await db.query(`SET search_path TO "${process.env.MEDIA_DB_SCHEMA}"`);
    for (const number of [1, 3]) {
      const acquisition = randomUUID();
      const folder = `foxytail-${acquisition}`;
      const source = path.join(incoming, folder, "episode.mp4");
      const destination = path.join(sectionFolder(root, "series"), folder, "episode.mp4");
      await mkdir(path.dirname(source));
      await copyFile(path.join(data, "movies", "Synthetic Movie.mp4"), source);
      await writeFile(
        path.join(path.dirname(source), "episode.nfo"),
        `<episodedetails><title>Manual episode ${number}</title><season>0</season><episode>${number}</episode></episodedetails>`,
      );
      const service = await completedDownload(acquisition);
      services.push(service);
      const integrationResponse = await page.request.post("/api/v1/integrations", {
        headers,
        data: {
          name: `${title} ${number}`,
          kind: "sabnzbd",
          base_url: service.url,
          secret: service.secret,
          options: { download_path: { remote_root: "/downloads", local_root: incoming } },
        },
      });
      expect(integrationResponse.status()).toBe(200);
      const integration = (await integrationResponse.json()).id;
      integrations.push(integration);
      await db.query("UPDATE requests SET status='validating' WHERE id=$1", [request]);
      await db.query(
        "INSERT INTO acquisitions(id,request_id,integration_id,library_id,fingerprint,nzo_id,status,source_directory) VALUES($1,$2,$3,$4,$5,$5,'validating',$6)",
        [acquisition, request, integration, library, acquisition, `/downloads/${folder}`],
      );
      const imported = await page.request.post(`/api/v1/integrations/${integration}/action`, {
        headers,
        data: { action: "import", nzo_id: acquisition, library_id: library },
      });
      expect(imported.status()).toBe(200);
      const detail = async () => (await page.request.get(`/api/v1/requests/${request}`)).json();
      await expect
        .poll(async () => (await detail()).request.status, { timeout: 20000 })
        .toBe(number === 3 ? "available" : "monitoring");
      const current = await detail();
      expect(
        current.episodes.map((episode: { episode: number; available: boolean }) => [
          episode.episode,
          episode.available,
        ]),
      ).toEqual([
        [1, true],
        [3, number === 3],
      ]);
      const expected = await db.query(
        "SELECT c.payload FROM tv_expected_catalogs c JOIN tv_series s ON s.id=c.series_id WHERE s.library_id=$1 AND c.source_key=$2",
        [library, `request:${request}`],
      );
      expect(expected.rows[0].payload.map((episode: { number: number }) => episode.number)).toEqual(
        [1, 3],
      );
      expect(await readFile(destination)).toEqual(await readFile(source));
      await episodes.getByRole("button", { name: "Refresh episodes", exact: true }).click();
      await expect(episodes.getByText("Available", { exact: true })).toHaveCount(
        number === 3 ? 2 : 1,
      );
    }
    await page.getByRole("button", { name: "Refresh requests", exact: true }).click();
    await expect(row.locator(".request-status")).toHaveText("Ready to watch");
    await row.getByRole("button", { name: "View media", exact: true }).click();
    await expect(row.getByRole("button", { name: "Play", exact: true })).toHaveCount(2);
    await row.getByRole("button", { name: "Play", exact: true }).first().click();
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime))
      .toBeGreaterThan(0.1);
    await page.getByRole("button", { name: "Close player", exact: true }).click();
  } catch (error) {
    failures.push(error);
  } finally {
    try {
      for (const integration of integrations)
        await db.query("UPDATE integrations SET enabled=false WHERE id=$1", [integration]);
    } catch (error) {
      failures.push(error);
    }
    const results = await Promise.allSettled([
      db.end(),
      ...services.map((service) => service.close()),
    ]);
    for (const result of results) if (result.status === "rejected") failures.push(result.reason);
  }
  if (failures.length) throw new AggregateError(failures, "Manual season verification failed");
});

test("season episode review keeps bounded pages and accepts seasonal anime", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  await openScreen(page, "Requests");
  const form = await openRequestForm(page);
  const title = `Seasonal anime ${randomUUID()}`;
  await form.getByLabel("Title", { exact: true }).fill(title);
  await form.getByRole("combobox", { name: "Type", exact: true }).selectOption("anime");
  await form.getByRole("combobox", { name: "Numbering", exact: true }).selectOption("season");
  await form.getByRole("combobox", { name: "Scope", exact: true }).selectOption("season");
  await form.getByLabel("Season", { exact: true }).fill("1");
  await form.getByLabel("Episodes", { exact: true }).fill("1-61");
  await form.getByRole("button", { name: "Request", exact: true }).click();
  const row = page
    .locator("li[data-request-id]")
    .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
  await row.getByRole("button", { name: "View episodes", exact: true }).click();
  const episodes = row.getByRole("region", { name: "Requested episodes", exact: true });
  await expect(episodes.getByRole("listitem")).toHaveCount(50);
  await expect(
    episodes.getByRole("button", { name: "Previous episodes", exact: true }),
  ).toBeDisabled();
  await episodes.getByRole("button", { name: "Next episodes", exact: true }).click();
  await expect(episodes.getByRole("listitem")).toHaveCount(11);
  await expect(episodes.getByText("Episode 51", { exact: true })).toBeVisible();
  await expect(episodes.getByRole("button", { name: "Next episodes", exact: true })).toBeDisabled();
  await episodes.getByRole("button", { name: "Previous episodes", exact: true }).click();
  await expect(episodes.getByText("Episode 1", { exact: true })).toBeVisible();
});
