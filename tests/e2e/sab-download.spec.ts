import { openDownloads, respondToConfirmation, openScreen, openRequestForm } from "./fixtures";
import { submittedDownload, queuedRelease } from "../fixtures/submissions";
import { providerCacheSignature } from "../fixtures/provider-cache";
import { test, expect } from "./fixtures";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import type { ProviderOperation } from "@foxytail/contracts";
import { retryProxy } from "../fixtures/sab-retry-proxy";
import { newznabFixture } from "../fixtures/newznab";

test.use({ actionTimeout: 15000 });

const configured = [
  "SAB_DOWNLOAD_TEST_URL",
  "SAB_DOWNLOAD_TEST_API_KEY",
  "E2E_SAB_INCOMING",
  "E2E_SAB_READY",
  "NNTP_TEST_SHA256",
].every((name) => process.env[name]);
if (process.env.CI && !configured) throw new Error("CI requires a real SABnzbd download fixture");

test("reviewed Newznab release imports real NNTP media and recovers a lost retry reply", async ({
  page,
}) => {
  test.skip(!configured, "Requires an isolated SABnzbd and NNTP article fixture");
  test.setTimeout(240000);
  const service = new URL("api", `${process.env.SAB_DOWNLOAD_TEST_URL!.replace(/\/$/, "")}/`);
  const proxy = await retryProxy(service);
  let integrationId: string | undefined;
  const article = randomUUID();
  const marker = path.join(process.env.E2E_SAB_READY!, article);
  const incoming = path.resolve(process.env.E2E_SAB_INCOMING!);
  expect(incoming).toBe(path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "incoming"));
  expect(process.env.NNTP_TEST_SHA256).toMatch(/^[a-f0-9]{64}$/);
  const sab = async (fields: Record<string, string>) => {
    const response = await fetch(service, {
      method: "POST",
      body: new URLSearchParams({
        apikey: process.env.SAB_DOWNLOAD_TEST_API_KEY!,
        output: "json",
        ...fields,
      }),
      signal: AbortSignal.timeout(20000),
    });
    expect(response.status).toBe(200);
    return response.json();
  };
  const verifyBytes = async (nzo: string) => {
    await expect
      .poll(
        async () => {
          const result = await sab({ mode: "history", nzo_ids: nzo });
          const slot = result.history.slots.find(
            (entry: { nzo_id: string }) => entry.nzo_id === nzo,
          );
          return (
            slot?.status === "Completed" &&
            slot.loaded === false &&
            slot.storage?.startsWith("/downloads/")
          );
        },
        { timeout: 30000, intervals: [250, 500, 1000] },
      )
      .toBe(true);
    const result = await sab({ mode: "history", nzo_ids: nzo });
    const slot = result.history.slots.find((entry: { nzo_id: string }) => entry.nzo_id === nzo);
    expect(slot.status).toBe("Completed");
    expect(slot.storage).toMatch(/^\/downloads\//);
    const relative = path.posix.relative("/downloads", slot.storage);
    expect(relative).not.toMatch(/^\.\.(\/|$)/);
    const storage = path.resolve(incoming, ...relative.split("/"));
    expect(storage.startsWith(`${incoming}${path.sep}`)).toBe(true);
    const file = (await stat(storage)).isDirectory() ? path.join(storage, "track.flac") : storage;
    const bytes = await readFile(file);
    expect(bytes.subarray(0, 4).toString()).toBe("fLaC");
    expect(createHash("sha256").update(bytes).digest("hex")).toBe(process.env.NNTP_TEST_SHA256);
  };
  try {
    await page.goto("/");
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    const [signedIn] = await Promise.all([
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/auth/login") && response.request().method() === "POST",
      ),
      page.getByRole("button", { name: "Sign in", exact: true }).click(),
    ]);
    expect(signedIn.status()).toBe(200);
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    await openScreen(page, "Settings");
    await page.getByRole("tab", { name: "Libraries", exact: true }).click();
    const destination = path.resolve("data", process.env.MEDIA_DB_SCHEMA!, "managed-downloads");
    await mkdir(destination, { recursive: true });
    const libraries = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Libraries", exact: true }) });
    await libraries.getByRole("button", { name: "Add library", exact: true }).click();
    const libraryForm = page.getByRole("form", { name: "Add library", exact: true });
    await libraryForm.getByLabel("Name", { exact: true }).fill("Downloaded music");
    await libraryForm
      .getByRole("combobox", { name: "Folder type", exact: true })
      .selectOption("music");
    await libraryForm.getByLabel("Server folder", { exact: true }).fill(destination);
    await libraryForm.getByLabel("Download target", { exact: true }).check();
    await libraryForm.getByRole("button", { name: "Add library", exact: true }).click();
    await expect(libraries.locator("li").filter({ hasText: "Downloaded music" })).toBeVisible();
    await page.getByRole("tab", { name: "Server", exact: true }).click();
    const integrations = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Integrations", exact: true }) });
    await integrations.getByRole("button", { name: "Add integration", exact: true }).click();
    const integrationForm = page.getByRole("form", { name: "Add integration", exact: true });
    await integrationForm.getByLabel("Name", { exact: true }).fill("NNTP download verification");
    await integrationForm.getByLabel("URL", { exact: true }).fill(proxy.url);
    await integrationForm
      .getByLabel("API key", { exact: true })
      .fill(process.env.SAB_DOWNLOAD_TEST_API_KEY!);
    await integrationForm
      .getByRole("button", { name: "Different folders on this server", exact: true })
      .click();
    await integrationForm
      .getByLabel("SABnzbd completed folder", { exact: true })
      .fill("/downloads");
    await integrationForm.getByLabel("Same folder on this server", { exact: true }).fill(incoming);
    await integrationForm.getByRole("button", { name: "Add integration", exact: true }).click();
    await expect(
      integrations.locator("li").filter({ hasText: "NNTP download verification" }),
    ).toBeVisible();
    const services = await (await page.request.get("/api/v1/integrations")).json();
    const integration = services.find(
      (entry: { name: string }) => entry.name === "NNTP download verification",
    );
    integrationId = integration.id;
    expect(integration.can_import).toBe(true);
    const libraryList = await (await page.request.get("/api/v1/libraries")).json();
    const library = libraryList.find(
      (entry: { name: string }) => entry.name === "Downloaded music",
    );
    const route = `/api/v1/integrations/${integration.id}`;
    for (const delayed of [false, true]) {
      const title = `NNTP ${delayed ? "retry" : "download"} ${randomUUID()}`;
      await openScreen(page, "Requests");
      const requestForm = await openRequestForm(page);
      await requestForm.getByLabel("Title", { exact: true }).fill(title);
      await requestForm.getByRole("combobox", { name: "Type", exact: true }).selectOption("music");
      await requestForm.getByRole("button", { name: "Request", exact: true }).click();
      await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
      const requests = await (await page.request.get("/api/v1/requests")).json();
      const request = requests.find((entry: { title: string }) => entry.title === title);
      let requestId = request.id;
      if (!delayed) {
        const schema = process.env.MEDIA_DB_SCHEMA!;
        if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid schema");
        const database = new pg.Client({
          host: process.env.DB_HOST,
          port: Number(process.env.DB_PORT),
          database: process.env.DB_NAME,
          user: process.env.DB_USERNAME,
          password: process.env.DB_PASSWORD,
        });
        await database.connect();
        try {
          const service = (
            await database.query(
              `INSERT INTO ${schema}.integrations(id,kind,name,base_url,encrypted_secret,options) VALUES(gen_random_uuid(),'musicbrainz','Download identity verification','https://musicbrainz.org','unused controlled cache',$1) RETURNING id`,
              [{ cache_ttl_seconds: 3600, contact: "fixture@example.invalid" }],
            )
          ).rows[0].id;
          const signature = await providerCacheSignature(database, schema, service);
          const reference = {
            entity: "release-group",
            id: "00000000-0000-4000-8000-000000000042",
            locale: "en",
          };
          await database.query(
            `INSERT INTO ${schema}.provider_cache(integration_id,entity,external_id,locale,patch,expires_at,configuration_signature) VALUES($1,'release-group',$2,'en',$3,now()+interval '1 hour',$4)`,
            [
              service,
              reference.id,
              {
                provider: "musicbrainz",
                reference,
                fields: { title },
                external_ids: {
                  "musicbrainz:release-group": { entity: "release-group", id: reference.id },
                },
                fetched_at: new Date().toISOString(),
                attribution: "MusicBrainz",
              },
              signature,
            ],
          );
          const identity = await (await page.request.get("/api/v1/auth/me")).json();
          await page.request.patch(`/api/v1/requests/${request.id}`, {
            headers: { "X-CSRF-Token": identity.csrf },
            data: { status: "cancelled" },
          });
          const started = await page.request.post("/api/v1/requests/from-provider", {
            headers: { "X-CSRF-Token": identity.csrf },
            data: { integration_id: service, reference, kind: "music" },
          });
          expect(started.status()).toBe(202);
          const operation = (await started.json()).id;
          await expect
            .poll(
              async () => {
                const resolved: ProviderOperation = await (
                  await page.request.get(`/api/v1/provider-operations/${operation}`)
                ).json();
                return resolved.state;
              },
              { timeout: 15000 },
            )
            .toBe("ready");
          const resolved: ProviderOperation = await (
            await page.request.get(`/api/v1/provider-operations/${operation}`)
          ).json();
          if (resolved.result?.type !== "request")
            throw new Error("Request resolution returned no request");
          requestId = resolved.result.request.id;
          request.id = requestId;
          await page.getByRole("button", { name: "Refresh requests", exact: true }).click();
        } finally {
          await database.end();
        }
      }
      const detail = async () => (await page.request.get(`/api/v1/requests/${requestId}`)).json();

      const nzb = `<?xml version="1.0"?><nzb xmlns="http://www.newzbin.com/DTD/2003/nzb"><file poster="fixture" date="${Math.floor(Date.now() / 1000)}" subject='"track.flac" yEnc (1/1)'><groups><group>alt.binaries.foxytail-fixture</group></groups><segments><segment bytes="100000" number="1">foxytail-${delayed ? "delayed" : "fixture"}-${delayed ? article : randomUUID()}@media.invalid</segment></segments></file></nzb>`;
      let response;
      let acquisition: string;
      if (delayed) {
        await openDownloads(page, integration.id);
        await page.getByRole("button", { name: "Upload NZB", exact: true }).click();
        await page
          .getByRole("combobox", { name: "Request", exact: true })
          .selectOption({ label: title });
        await page
          .getByRole("combobox", { name: "Import library", exact: true })
          .selectOption(delayed ? "" : library.id);

        await page.getByLabel("NZB file", { exact: true }).setInputFiles({
          name: "download.nzb",
          mimeType: "application/x-nzb",
          buffer: Buffer.from(nzb),
        });
        const submission = page.waitForResponse((response) =>
          response.url().endsWith(`${route}/action`),
        );
        await page.getByRole("button", { name: "Submit NZB", exact: true }).click();
        response = await submission;
        expect(response.status()).toBe(202);
        acquisition = (await response.json()).acquisition_id;
      } else {
        const indexer = await newznabFixture(title, nzb);
        try {
          const identity = await (await page.request.get("/api/v1/auth/me")).json();
          const created = await page.request.post("/api/v1/integrations", {
            headers: { "X-CSRF-Token": identity.csrf },
            data: {
              kind: "newznab",
              name: "Release review verification",
              base_url: indexer.url,
              secret: indexer.secret,
            },
          });
          expect(created.status()).toBe(200);
          const indexerId = (await created.json()).id;
          const row = page.locator(`[data-request-id="${request.id}"]`);
          await row.getByRole("button", { name: "Find releases", exact: true }).click();
          const review = page.getByRole("region", { name: `Releases for ${title}`, exact: true });
          await review
            .getByRole("combobox", { name: "Indexer", exact: true })
            .selectOption(indexerId);
          await review.getByRole("combobox", { name: "Format", exact: true }).selectOption("flac");
          await review.getByRole("button", { name: "Search releases", exact: true }).click();
          await expect(review.getByRole("heading", { level: 4 })).toHaveCount(3, {
            timeout: 30000,
          });
          const good = review.locator("li").filter({
            has: page.getByRole("heading", { name: `${title}.FLAC-TEST`, exact: true }),
          });
          const wrong = review
            .locator("li")
            .filter({ has: page.getByRole("heading", { name: `${title}.MP3`, exact: true }) });
          const locked = review.locator("li").filter({
            has: page.getByRole("heading", { name: `${title}.FLAC.Password`, exact: true }),
          });
          await expect(
            wrong.getByRole("button", { name: "Select release", exact: true }),
          ).toBeDisabled();
          await expect(
            locked.getByRole("button", { name: "Select release", exact: true }),
          ).toBeDisabled();
          expect(indexer.stats()).toEqual({ searches: 1, grabs: 0, errors: [] });
          await page
            .getByRole("dialog", { name: `Releases for ${title}`, exact: true })
            .getByRole("button", { name: "Close", exact: true })
            .click();
          await row.getByRole("button", { name: "Find releases", exact: true }).click();
          await good.getByRole("button", { name: "Select release", exact: true }).click();
          await review
            .getByRole("combobox", { name: "Downloader", exact: true })
            .selectOption(integration.id);
          await review
            .getByRole("combobox", { name: "Import library", exact: true })
            .selectOption(library.id);
          const selection = page.waitForResponse(
            (reply) =>
              reply.url().includes(`/api/v1/requests/${request.id}/releases/`) &&
              reply.url().endsWith("/submit"),
          );
          await review.getByRole("button", { name: "Download release", exact: true }).click();
          response = await selection;
          expect(response.status()).toBe(202);
          acquisition = await queuedRelease(page.request, (await response.json()).id);
          expect(indexer.stats()).toEqual({ searches: 1, grabs: 1, errors: [] });
        } finally {
          await indexer.close();
        }
      }
      let nzo = (await submittedDownload(page.request, acquisition!)).nzo_id;
      if (delayed) {
        await expect
          .poll(async () => (await detail()).request.reason, { timeout: 90000, intervals: [1000] })
          .toBe("download_failed");
        await expect(
          page
            .locator("li")
            .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
            .getByRole("button", { name: "Retry download", exact: true }),
        ).toBeVisible();
        await writeFile(marker, "");
        const retryResponse = page.waitForResponse((entry) =>
          entry.url().endsWith(`${route}/action`),
        );
        await page
          .locator("li")
          .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
          .getByRole("button", { name: "Retry download", exact: true })
          .click();
        expect((await retryResponse).status()).toBe(502);
        await expect(page.getByRole("alert")).toContainText(
          "Checking whether the download restarted",
        );
        await page.getByRole("button", { name: "Dismiss error", exact: true }).click();
        expect(proxy.retryCount).toBe(1);
        expect(proxy.retryFailure).toBeUndefined();
        expect(proxy.recoveredId).toMatch(/^[a-f0-9-]{36}$/);
        expect(proxy.recoveredId).not.toBe(nzo);
        nzo = proxy.recoveredId!;
        await expect
          .poll(async () => (await detail()).request.status, { timeout: 90000, intervals: [1000] })
          .toBe("validating");
        const history = (await detail()).history;
        expect(
          history.some((entry: { reason: string }) => entry.reason === "download_retry_pending"),
        ).toBe(true);
        expect(
          history.some((entry: { reason: string }) => entry.reason === "download_failed"),
        ).toBe(true);
        expect(proxy.retryCount).toBe(1);
      } else {
        await expect
          .poll(async () => (await detail()).request.reason, { timeout: 90000, intervals: [1000] })
          .toBe("import_identity_review");
        await openDownloads(page, integration.id);
        await page.getByRole("button", { name: "History", exact: true }).click();
        const row = page
          .locator("li")
          .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
        await row.getByRole("button", { name: "Review import", exact: true }).click();
        const review = page.getByRole("dialog", { name: "Review import", exact: true });
        await expect(review.locator(".import-review-destination")).toContainText(library.name);
        await review.getByLabel("These files match the requested title", { exact: true }).check();
        await review.getByRole("button", { name: "Import files", exact: true }).click();
        await expect
          .poll(async () => (await detail()).request.status, { timeout: 90000, intervals: [1000] })
          .toBe("available");
      }
      const downloads = await (await page.request.get(`${route}/queue`)).json();
      expect(
        downloads.history.filter(
          (entry: { request_id: string }) => entry.request_id === request.id,
        ),
      ).toEqual([expect.objectContaining({ nzo_id: nzo, title, status: "Completed" })]);
      await verifyBytes(nzo);
      if (delayed) {
        const download = page.locator("li").filter({
          has: page.getByRole("heading", { name: title, exact: true }),
        });
        await page.getByRole("button", { name: "History", exact: true }).click();
        await download.getByRole("button", { name: "Import download", exact: true }).click();
        const importing = page.getByRole("dialog", { name: "Import download", exact: true });
        await importing
          .getByRole("combobox", { name: "Library", exact: true })
          .selectOption(library.id);
        await importing.getByRole("button", { name: "Import download", exact: true }).click();
        await expect
          .poll(async () => (await detail()).request.status, { timeout: 30000, intervals: [500] })
          .toBe("available");
      }
      const available = await detail();
      expect(available.items).toHaveLength(1);
      expect(available.history.map((entry: { reason: string }) => entry.reason)).toEqual(
        expect.arrayContaining(["download_completed", "import_started", "import_completed"]),
      );
      const downloaded = await sab({ mode: "history", nzo_ids: nzo });
      const slot = downloaded.history.slots.find(
        (entry: { nzo_id: string }) => entry.nzo_id === nzo,
      );
      const relative = path.posix.relative("/downloads", slot.storage);
      const storage = path.resolve(incoming, ...relative.split("/"));
      const importedFile = (await stat(storage)).isDirectory()
        ? path.join(destination, path.posix.basename(relative), "track.flac")
        : path.join(
            destination,
            path.posix.basename(path.posix.dirname(relative)),
            path.posix.basename(relative),
          );
      const imported = await readFile(importedFile);
      expect(createHash("sha256").update(imported).digest("hex")).toBe(
        process.env.NNTP_TEST_SHA256,
      );
      if (!delayed) {
        const identity = await (await page.request.get("/api/v1/auth/me")).json();
        const scan = async () => {
          const response = await page.request.post(`/api/v1/libraries/${library.id}/scan`, {
            headers: { "X-CSRF-Token": identity.csrf },
          });
          expect(response.ok()).toBeTruthy();
        };
        await rename(importedFile, importedFile + ".hidden");
        await scan();
        await expect
          .poll(async () => (await detail()).request.reason, { timeout: 20000 })
          .toBe("catalog_media_unavailable");
        await rename(importedFile + ".hidden", importedFile);
        await scan();
        await expect
          .poll(async () => (await detail()).request.status, { timeout: 20000 })
          .toBe("available");
        expect((await detail()).items).toHaveLength(1);
      }
      await openScreen(page, "Requests");
      const requestRow = page.locator("li").filter({
        has: page.getByRole("heading", { name: title, exact: true }),
      });
      await requestRow.getByRole("button", { name: "View media", exact: true }).click();
      await requestRow.getByRole("button", { name: "Play", exact: true }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await expect
        .poll(
          () => page.locator("audio").evaluate((audio) => (audio as HTMLAudioElement).currentTime),
          {
            timeout: 15000,
          },
        )
        .toBeGreaterThan(0.1);
      await page.getByRole("button", { name: "Close player", exact: true }).click();
    }
    await openScreen(page, "Settings");
    await page.getByRole("tab", { name: "Server", exact: true }).click();
    const integrationRow = page.locator("li").filter({ hasText: "NNTP download verification" });
    await integrationRow.getByRole("button", { name: "Disable integration", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(
      integrationRow.getByRole("button", { name: "Enable integration", exact: true }),
    ).toBeVisible();
    expect((await page.request.get(`${route}/queue`)).status()).toBe(404);
    await integrationRow.getByRole("button", { name: "Enable integration", exact: true }).click();
    await expect(
      integrationRow.getByRole("button", { name: "Disable integration", exact: true }),
    ).toBeVisible();
  } finally {
    try {
      if (integrationId) {
        const identity = await (await page.request.get("/api/v1/auth/me")).json();
        expect(
          (
            await page.request.patch(`/api/v1/integrations/${integrationId}`, {
              headers: { "X-CSRF-Token": identity.csrf },
              data: { enabled: false },
            })
          ).status(),
        ).toBe(204);
      }
    } finally {
      await test.info().attach("downloader-proxy.json", {
        body: JSON.stringify(proxy.operations, null, 2),
        contentType: "application/json",
      });
      await proxy.close();
    }
    await rm(marker, { force: true });
    for (const nzo of proxy.submitted) {
      expect(nzo).toMatch(/^[a-f0-9-]{36}$/);
      await sab({ mode: "queue", name: "delete", value: nzo, del_files: "0" });
      await sab({ mode: "history", name: "delete", value: nzo, archive: "0" });
    }
  }
});
