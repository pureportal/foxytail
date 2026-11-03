import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import type { Browser, Page, PlaywrightWorkerArgs } from "@playwright/test";
import type { DeviceCredential } from "../../packages/sdk/src/index";
import { test, expect } from "./fixtures";
import { renderer } from "./support/device-renderer";

const schema = process.env.MEDIA_DB_SCHEMA!;
if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid device refresh test schema");

function database() {
  return new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
}

async function connectedDevice(
  page: Page,
  browser: Browser,
  playwright: PlaywrightWorkerArgs["playwright"],
  baseURL: string,
  faults?: Parameters<typeof renderer>[4],
) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse(
    (response) => response.url().endsWith("/auth/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  const owner = await (await signedIn).json();
  const connection = await renderer(browser, playwright, baseURL, async () => {}, faults);
  const catalogReady = connection.client.waitForResponse(
    (response) =>
      response.url().startsWith(`${connection.origin}/api/v1/items`) &&
      response.request().method() === "GET" &&
      response.status() === 200,
  );
  const issued = connection.client.waitForResponse(
    async (response) =>
      response.url().endsWith("/auth/device/poll") &&
      response.status() === 200 &&
      (await response.json()).status === "approved",
  );
  const approval = await page.request.post("/api/v1/auth/device/approve", {
    headers: { "X-CSRF-Token": owner.csrf },
    data: { user_code: connection.challenge().user_code, administration: false },
  });
  expect(approval.status()).toBe(200);
  await issued;
  await expect(
    connection.client.getByRole("heading", { name: "Library", exact: true }),
  ).toBeVisible();
  await catalogReady;
  await expect(
    connection.client.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeEnabled();
  expect(connection.identity().admin).toBe(false);
  expect(connection.identity().unlocked).toBe(false);
  return connection;
}

async function refreshCatalog(connection: Awaited<ReturnType<typeof renderer>>) {
  const response = connection.client.waitForResponse(
    (response) =>
      response.url().startsWith(`${connection.origin}/api/v1/items`) &&
      response.request().method() === "GET" &&
      response.status() === 200,
  );
  await connection.client.getByRole("button", { name: "Refresh", exact: true }).click();
  await response;
  await expect(
    connection.client.getByRole("button", { name: "Refresh", exact: true }),
  ).toBeEnabled();
}

test("desktop recovers a lost refresh reply and restores the rotated credential after reload", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  let drop = true;
  const connection = await connectedDevice(page, browser, playwright, baseURL!, {
    dropRefreshReply: async () => {
      if (!drop) return false;
      drop = false;
      return true;
    },
  });
  const db = database();
  try {
    await db.connect();
    const original = JSON.parse(connection.stored()!) as DeviceCredential;
    await db.query(
      `UPDATE ${schema}.sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
      [original.session_id],
    );
    await connection.client.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(connection.client.getByRole("alert")).toBeVisible();
    await expect.poll(() => connection.refreshes.length).toBe(1);
    const pending = JSON.parse(connection.stored()!) as DeviceCredential;
    expect(pending.refresh_request_id).toBeTruthy();
    expect(pending.refresh_token).toBe(original.refresh_token);
    await refreshCatalog(connection);
    await expect(connection.client.getByRole("alert")).toHaveCount(0);
    const current = JSON.parse(connection.stored()!) as DeviceCredential;
    expect(current.access_token).not.toBe(original.access_token);
    expect(current.refresh_token).not.toBe(original.refresh_token);
    expect(current.refresh_request_id).toBeUndefined();
    expect(current.session_id).toBe(original.session_id);
    expect(connection.refreshes).toHaveLength(2);
    expect(connection.refreshes[1]!.request).toEqual(connection.refreshes[0]!.request);
    expect(connection.refreshes[1]!.response!.refresh_token).toBe(
      connection.refreshes[0]!.response!.refresh_token,
    );
    const stored = await db.query(
      `SELECT token_hash,administration,unlocked_until FROM ${schema}.sessions WHERE id=$1`,
      [current.session_id],
    );
    expect(stored.rows[0].token_hash).toBe(
      createHash("sha256").update(current.access_token).digest("hex"),
    );
    expect(stored.rows[0].administration).toBe(false);
    expect(stored.rows[0].unlocked_until).toBeNull();
    const addresses = await connection.client.evaluate(() =>
      localStorage.getItem("foxytail.servers"),
    );
    for (const secret of [
      original.access_token,
      original.refresh_token,
      current.access_token,
      current.refresh_token,
    ])
      expect(addresses).not.toContain(secret);
    await connection.client.reload();
    await connection.client.getByLabel("Server address", { exact: true }).fill(connection.origin);
    await connection.client.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(
      connection.client.getByRole("heading", { name: "Library", exact: true }),
    ).toBeVisible();
    expect(connection.polls()).toBe(1);
    expect(connection.refreshes).toHaveLength(2);
    expect(JSON.parse(connection.stored()!).access_token).toBe(current.access_token);
  } finally {
    await connection.close();
    await db.end();
  }
});

test("desktop retries a failed rotated credential write and clears access after refresh replay", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  let fail = true;
  const connection = await connectedDevice(page, browser, playwright, baseURL!, {
    beforeReplace: async (value) => {
      if (fail && !JSON.parse(value).refresh_request_id) {
        fail = false;
        throw new Error("Protected storage unavailable");
      }
    },
  });
  const db = database();
  try {
    await db.connect();
    const original = JSON.parse(connection.stored()!) as DeviceCredential;
    await db.query(
      `UPDATE ${schema}.sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
      [original.session_id],
    );
    await connection.client.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(connection.client.getByRole("alert")).toBeVisible();
    expect(JSON.parse(connection.stored()!).access_token).toBe(original.access_token);
    expect(JSON.parse(connection.stored()!).refresh_request_id).toBeTruthy();
    await refreshCatalog(connection);
    await expect(connection.client.getByRole("alert")).toHaveCount(0);
    expect(connection.refreshes[1]!.request).toEqual(connection.refreshes[0]!.request);
    const current = JSON.parse(connection.stored()!) as DeviceCredential;
    expect(current.refresh_token).not.toBe(original.refresh_token);
    const replay = await connection.proxy.post(`${baseURL}/api/v1/auth/device/refresh`, {
      headers: { Origin: new URL(baseURL!).origin },
      data: {
        server_id: original.server_id,
        refresh_token: original.refresh_token,
        request_id: randomUUID(),
      },
    });
    expect(replay.status()).toBe(401);
    expect((await replay.json()).error).toBe("refresh_credential_reused");
    await connection.client.getByRole("button", { name: "Refresh", exact: true }).click();
    await expect(
      connection.client.getByRole("heading", { name: "Connect to server", exact: true }),
    ).toBeVisible();
    await expect.poll(() => connection.stored()).toBeNull();
    const rejected = await connection.proxy.get(`${baseURL}/api/v1/auth/me`, {
      headers: { Authorization: `Bearer ${current.access_token}` },
    });
    expect(rejected.status()).toBe(401);
  } finally {
    await connection.close();
    await db.end();
  }
});
