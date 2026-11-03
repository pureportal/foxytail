import { openDownloads, respondToConfirmation, openScreen, openRequestForm } from "./fixtures";
import { submittedDownload } from "../fixtures/submissions";
import { test, expect } from "./fixtures";
import { randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
test.use({ actionTimeout: 15000 });

if (process.env.CI && (!process.env.SAB_TEST_URL || !process.env.SAB_TEST_API_KEY)) {
  throw new Error("CI requires an isolated real SABnzbd service");
}

test("real SABnzbd submission, controls, and protected download isolation", async ({
  page,
  playwright,
}) => {
  test.skip(
    !process.env.SAB_TEST_URL || !process.env.SAB_TEST_API_KEY,
    "Requires an isolated real SABnzbd service",
  );
  const service = new URL("api", `${process.env.SAB_TEST_URL!.replace(/\/$/, "")}/`);
  const submitted = new Set<string>();
  const nzb = await readFile("crates/server/tests/fixtures/valid.nzb", "utf8");
  const title = `Download ${randomUUID()}`;
  const privateTitle = `Private download ${randomUUID()}`;
  const other = await playwright.request.newContext();
  const sab = async (fields: Record<string, string>) => {
    const response = await fetch(service, {
      method: "POST",
      body: new URLSearchParams({
        apikey: process.env.SAB_TEST_API_KEY!,
        output: "json",
        ...fields,
      }),
      signal: AbortSignal.timeout(20000),
    });
    expect(response.status).toBe(200);
    return (await response.json()) as { status?: boolean; nzo_ids?: string[] };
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
    const identity = await (await page.request.get("/api/v1/auth/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf as string };
    await openScreen(page, "Settings");
    await page.getByRole("tab", { name: "Server", exact: true }).click();
    const integrations = page
      .locator("section")
      .filter({ has: page.getByRole("heading", { name: "Integrations", exact: true }) });
    await integrations.getByRole("button", { name: "Add integration", exact: true }).click();
    const integrationForm = page.getByRole("form", { name: "Add integration", exact: true });
    await integrationForm.getByLabel("Name", { exact: true }).fill("Verification SABnzbd");
    await integrationForm.getByLabel("URL", { exact: true }).fill(process.env.SAB_TEST_URL!);
    await integrationForm
      .getByLabel("API key", { exact: true })
      .fill(process.env.SAB_TEST_API_KEY!);
    await integrationForm.getByRole("button", { name: "Add integration", exact: true }).click();
    const integrationRow = integrations.locator("li").filter({ hasText: "Verification SABnzbd" });
    await expect(integrationRow).toBeVisible();
    const configured = await (await page.request.get("/api/v1/integrations")).json();
    const integration = configured.find(
      (entry: { name: string }) => entry.name === "Verification SABnzbd",
    );
    expect(integration.secret).toBeUndefined();
    expect(integration.encrypted_secret).toBeUndefined();
    const route = `/api/v1/integrations/${integration.id}`;
    const tested = page.waitForResponse(
      (response) =>
        response.url().endsWith(`${route}/test`) && response.request().method() === "POST",
      { timeout: 45000 },
    );
    await integrationRow.getByRole("button", { name: "Test integration", exact: true }).click();
    const result = await tested;
    expect(result.status()).toBe(202);
    const { id: checkId } = await result.json();
    const operation = async () =>
      await (await page.request.get(`/api/v1/provider-operations/${checkId}`)).json();
    await expect.poll(async () => (await operation()).state, { timeout: 45000 }).toBe("ready");
    expect((await operation()).result.diagnostic.version).toBe("5.1.3");
    await expect(integrationRow.getByRole("status")).toHaveText("Connected \u00b7 SABnzbd 5.1.3");
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill(title);
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
    const publicRequests = await (await page.request.get("/api/v1/requests")).json();
    const publicRequest = publicRequests.find((entry: { title: string }) => entry.title === title);
    await openDownloads(page, integration.id);
    await page.getByRole("button", { name: "Upload NZB", exact: true }).click();
    await page
      .getByRole("combobox", { name: "Request", exact: true })
      .selectOption({ label: title });
    await page.getByLabel("NZB file", { exact: true }).setInputFiles({
      name: "synthetic.nzb",
      mimeType: "application/x-nzb",
      buffer: Buffer.from(nzb.replace("fixture@", `${randomUUID()}@`)),
    });
    const submission = page.waitForResponse(
      (response) =>
        response.url().endsWith(`${route}/action`) && response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Submit NZB", exact: true }).click();
    const submittedResponse = await submission;
    expect(submittedResponse.status()).toBe(202);
    const publicDownload = await submittedDownload(
      page.request,
      (await submittedResponse.json()).acquisition_id,
    );
    submitted.add(publicDownload.nzo_id);
    const publicDetail = async () =>
      (await page.request.get(`/api/v1/requests/${publicRequest.id}`)).json();
    await expect
      .poll(
        async () => {
          const detail = await publicDetail();
          return detail.history.some(
            (entry: { reason: string }) =>
              entry.reason === "download_active" || entry.reason === "download_queued",
          );
        },
        { timeout: 30000 },
      )
      .toBe(true);
    const download = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
    await expect(download).toBeVisible();
    await download.getByRole("button", { name: "Pause download", exact: true }).click();
    await expect(download.getByText("Paused", { exact: true })).toBeVisible();
    expect(
      (await publicDetail()).history.some(
        (entry: { reason: string }) => entry.reason === "download_paused",
      ),
    ).toBe(true);
    await download.getByRole("button", { name: "Resume download", exact: true }).click();
    await expect(download.getByText("Paused", { exact: true })).toHaveCount(0);
    expect(
      (await publicDetail()).history.some(
        (entry: { reason: string }) => entry.reason === "download_resumed",
      ),
    ).toBe(true);

    expect(
      (
        await page.request.put("/api/v1/protected/pin", {
          headers,
          data: { password: process.env.E2E_ADMIN_PASSWORD!, pin: "24681357" },
        })
      ).status(),
    ).toBe(204);
    await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
    await page.getByLabel("PIN", { exact: true }).fill("24681357");
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Hide protected libraries", exact: true }),
    ).toBeVisible();
    const privateRequestResponse = await page.request.post("/api/v1/requests", {
      headers,
      data: { title: privateTitle, kind: "adult", protected: true },
    });
    expect(privateRequestResponse.status()).toBe(200);
    const privateRequest = await privateRequestResponse.json();
    const privateSubmission = await page.request.post(`${route}/action`, {
      headers,
      data: {
        action: "submit",
        request_id: privateRequest.id,
        nzb: nzb.replace("Synthetic", "Private synthetic").replace("fixture@", `${randomUUID()}@`),
      },
    });
    expect(privateSubmission.status()).toBe(202);
    const privateDownload = await submittedDownload(
      page.request,
      (await privateSubmission.json()).acquisition_id,
    );
    submitted.add(privateDownload.nzo_id);
    await page.getByRole("button", { name: "Refresh downloads", exact: true }).click();
    await expect(page.getByRole("heading", { name: privateTitle, exact: true })).toBeVisible();

    const username = `sab-${randomUUID()}`;
    const password = randomBytes(24).toString("hex");
    expect(
      (
        await page.request.post("/api/v1/accounts", {
          headers,
          data: { username, password, adult: true, admin: true },
        })
      ).status(),
    ).toBe(200);
    const base = new URL(page.url()).origin;
    const otherLogin = await other.post(`${base}/api/v1/auth/login`, {
      data: { username, password },
    });
    expect(otherLogin.status()).toBe(200);
    const otherHeaders = { "X-CSRF-Token": (await otherLogin.json()).csrf as string };
    expect(
      (
        await other.put(`${base}/api/v1/protected/pin`, {
          headers: otherHeaders,
          data: { password, pin: "87654321" },
        })
      ).status(),
    ).toBe(204);
    expect(
      (
        await other.post(`${base}/api/v1/protected/unlock`, {
          headers: otherHeaders,
          data: { pin: "87654321" },
        })
      ).status(),
    ).toBe(200);
    for (const action of ["pause", "resume", "cancel", "retry"]) {
      expect(
        (
          await other.post(`${base}${route}/action`, {
            headers: otherHeaders,
            data: { action, nzo_id: privateDownload.nzo_id },
          })
        ).status(),
      ).toBe(404);
    }
    expect(
      (
        await other.post(`${base}${route}/action`, {
          headers: otherHeaders,
          data: { action: "submit", request_id: privateRequest.id, nzb },
        })
      ).status(),
    ).toBe(404);
    const otherQueue = await (await other.get(`${base}${route}/queue`)).json();
    expect(JSON.stringify(otherQueue)).not.toContain(privateTitle);
    expect(
      otherQueue.queue.some((entry: { nzo_id: string }) => entry.nzo_id === publicDownload.nzo_id),
    ).toBe(true);

    const lock = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/protected/lock") && response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Hide protected libraries", exact: true }).click();
    expect((await lock).status()).toBe(204);
    await openDownloads(page, integration.id);
    await expect(page.getByRole("heading", { name: privateTitle, exact: true })).toHaveCount(0);
    const lockedQueue = await (await page.request.get(`${route}/queue`)).json();
    expect(JSON.stringify(lockedQueue)).not.toContain(privateTitle);
    expect(JSON.stringify(lockedQueue)).not.toContain(privateDownload.nzo_id);
    expect(Object.keys(lockedQueue).sort()).toEqual(["history", "queue", "submissions"]);
    expect(lockedQueue.queue).toHaveLength(1);
    expect(Object.keys(lockedQueue.queue[0]).sort()).toEqual([
      "acquisition_id",
      "import_state",
      "nzo_id",
      "percentage",
      "request_id",
      "stale",
      "status",
      "title",
    ]);
    expect(
      (
        await page.request.post(`${route}/action`, {
          headers,
          data: { action: "pause", nzo_id: "all" },
        })
      ).status(),
    ).toBe(400);
    const invalid = await page.request.post(`${route}/action`, {
      headers,
      data: {
        action: "submit",
        request_id: publicRequest.id,
        nzb: "<!DOCTYPE nzb SYSTEM 'http://127.0.0.1/private'><nzb/>",
      },
    });
    expect(invalid.status()).toBe(400);
    expect((await invalid.json()).error).toBe("invalid_nzb");
    await download.getByRole("button", { name: "Cancel download", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(download.getByText("Deleted", { exact: true })).toBeVisible();
    await expect(
      download.getByRole("button", { name: "Cancel download", exact: true }),
    ).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    const afterCancellation = await (await page.request.get(`${route}/queue`)).json();
    expect(
      afterCancellation.queue.some(
        (entry: { nzo_id: string }) => entry.nzo_id === publicDownload.nzo_id,
      ),
    ).toBe(false);
    expect(
      afterCancellation.history.find(
        (entry: { nzo_id: string }) => entry.nzo_id === publicDownload.nzo_id,
      ).status,
    ).toBe("Deleted");
    const cancelled = await publicDetail();
    expect(cancelled.request.status).toBe("monitoring");
    expect(cancelled.request.reason).toBe("download_cancelled");
    expect(
      cancelled.history.some((entry: { reason: string }) => entry.reason === "download_cancelled"),
    ).toBe(true);
  } finally {
    await other.dispose();
    for (const nzo of submitted) {
      expect(nzo).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/);
      await sab({ mode: "queue", name: "delete", value: nzo });
      await sab({ mode: "history", name: "delete", value: nzo });
    }
  }
});
