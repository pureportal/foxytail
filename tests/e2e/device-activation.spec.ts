import type { APIRequestContext } from "@playwright/test";
import { randomUUID } from "node:crypto";
import pg from "pg";
import {
  test,
  expect,
  type Page,
  type BrowserContext,
  createAccount,
  enterCredentials,
  recoveryLink,
} from "./fixtures";
import type { Identity } from "@foxytail/contracts";
import { deviceCodeGrant } from "@foxytail/sdk";

let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

async function openActivation(page: Page, code: string) {
  if (cookies.length) await page.context().addCookies(cookies);
  await page.goto(`/activate?code=${encodeURIComponent(code)}`);
  if (!cookies.length) {
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
    cookies = await page.context().cookies();
  }
  await expect(page.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
}

interface Challenge {
  deviceCode: string;
  userCode: string;
  serverId: string;
}

async function start(request: APIRequestContext, name: string): Promise<Challenge> {
  const response = await request.post("/oauth/device_authorization", {
    form: { client_id: "foxytail-tv", device_name: name, scope: "playback" },
  });
  expect(response.status()).toBe(200);
  const challenge: { device_code: string; user_code: string; server_id: string } =
    await response.json();
  return {
    deviceCode: challenge.device_code,
    userCode: challenge.user_code,
    serverId: challenge.server_id,
  };
}

function exchange(request: APIRequestContext, challenge: Challenge) {
  return request.post("/oauth/token", {
    form: {
      client_id: "foxytail-tv",
      grant_type: deviceCodeGrant,
      device_code: challenge.deviceCode,
    },
  });
}

test("activation preserves the code through sign-in and requires explicit viewing consent", async ({
  page,
  request,
}) => {
  const name = `QR television ${randomUUID()}`;
  const challenge = await start(request, name);
  await openActivation(page, challenge.userCode);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.getByRole("radio", { name: /^Only / })).toBeChecked();
  const devices = await page.request.get("/api/v1/devices?limit=100");
  expect(
    (await devices.json()).items.some((device: { name: string }) => device.name === name),
  ).toBe(false);
  let release!: () => void;
  let received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pendingRequest = new Promise<void>((resolve) => {
    received = resolve;
  });
  let approvals = 0;
  await page.route("**/api/v1/device-pairings/approve", async (route) => {
    approvals++;
    received();
    await held;
    await route.continue();
  });
  const approve = page.getByRole("button", { name: "Approve device", exact: true });
  try {
    await approve.click();
    await pendingRequest;
    await expect(approve).toBeDisabled();
    await expect(approve.locator(".spinner")).toHaveCount(1);
    await expect(
      page.getByRole("button", { name: "Review device", exact: true }).locator(".spinner"),
    ).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Deny device", exact: true })).toBeDisabled();
    expect(approvals).toBe(1);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
  await expect(page.getByRole("status").filter({ hasText: /^Device approved$/ })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve device", exact: true })).toHaveCount(0);
  const poll = await exchange(request, challenge);
  expect(poll.status()).toBe(200);
  const approved = await poll.json();
  expect(approved).toMatchObject({ scope: "playback", token_type: "Bearer" });
  expect(approved.server_id).toBe(challenge.serverId);
  const identityResponse = await request.get("/api/v1/me", {
    headers: { Authorization: `Bearer ${approved.access_token}` },
  });
  const identity: Identity = await identityResponse.json();
  expect(identity.admin).toBe(false);
  expect(identity.unlocked).toBe(false);
  const duplicate = await exchange(request, challenge);
  expect(duplicate.status()).toBe(400);
  expect(await duplicate.json()).toEqual({ error: "invalid_grant" });
});

test("activation denial creates no device session and accepts a fresh code", async ({
  page,
  request,
}) => {
  const name = `Denied television ${randomUUID()}`;
  const challenge = await start(request, name);
  await openActivation(page, challenge.userCode);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Deny device", exact: true }).click();
  const denied = page.getByRole("status").filter({ hasText: /^Device denied$/ });
  await expect(denied).toBeVisible();
  const poll = await exchange(request, challenge);
  expect(poll.status()).toBe(400);
  expect(await poll.json()).toEqual({ error: "access_denied" });
  const devices = await page.request.get("/api/v1/devices?limit=100");
  expect(
    (await devices.json()).items.some((device: { name: string }) => device.name === name),
  ).toBe(false);
  const next = await start(request, `Retry ${randomUUID()}`);
  await page.getByLabel("Device code", { exact: true }).fill(next.userCode);
  await page.getByRole("button", { name: "Review device", exact: true }).click();
  await expect(page.getByRole("button", { name: "Approve device", exact: true })).toBeVisible();
  await expect(denied).toHaveCount(0);
});

test("expired and malformed activation codes recover without approving a device", async ({
  page,
  request,
}) => {
  const challenge = await start(request, `Expired ${randomUUID()}`);
  const schema = process.env.MEDIA_DB_SCHEMA!;
  expect(schema).toMatch(/^e2e_[a-f0-9]+$/);
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  await database.connect();
  try {
    await database.query(
      `UPDATE "${schema}".pairing SET expires_at=now()-interval '1 second' WHERE user_code=$1`,
      [challenge.userCode.replace("-", "")],
    );
  } finally {
    await database.end();
  }
  await openActivation(page, challenge.userCode);
  await expect(page.getByRole("alert")).toHaveText(
    "The code is invalid or expired. Enter a new device code.",
  );
  await expect(page.getByRole("button", { name: "Approve device", exact: true })).toHaveCount(0);
  const requests: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("/device-pairings/challenge")) requests.push(request.url());
  });
  await page.goto("/activate?code=%3Cscript%3E");
  await expect(page.getByRole("alert")).toHaveText(
    "Device code is invalid; enter the eight characters shown on your device.",
  );
  expect(requests).toEqual([]);
  const next = await start(request, `Recovered ${randomUUID()}`);
  await page.getByLabel("Device code", { exact: true }).fill(next.userCode);
  await page.getByRole("button", { name: "Review device", exact: true }).click();
  await expect(page.getByRole("button", { name: "Approve device", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("activation binds approval to the signed-in account", async ({ page, browser, request }) => {
  const challenge = await start(request, `Account television ${randomUUID()}`);
  await openActivation(page, challenge.userCode);
  const identity: Identity = await (await page.request.get("/api/v1/me")).json();
  const viewer = await createAccount(page, identity.csrf, {
    name: "Viewer",
  });
  const context = await browser.newContext();
  try {
    const other = await context.newPage();
    await other.goto(await recoveryLink(viewer.email));
    await expect(other.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
    await other.goto(`/activate?code=${encodeURIComponent(challenge.userCode)}`);
    await expect(other.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
    await expect(other.getByText("Viewer", { exact: true })).toBeVisible();
    await other.getByRole("button", { name: "Approve device", exact: true }).click();
    await expect(other.getByRole("status").filter({ hasText: /^Device approved$/ })).toBeVisible();
  } finally {
    await context.close();
  }
  const poll = await exchange(request, challenge);
  expect(poll.status()).toBe(200);
  const approved = await poll.json();
  expect(approved.scope).toBe("playback");
  const paired: Identity = await (
    await request.get("/api/v1/me", {
      headers: { Authorization: `Bearer ${approved.access_token}` },
    })
  ).json();
  expect(paired.accountId).toBe(viewer.id);
  expect(paired.admin).toBe(false);
  expect(paired.adult).toBe(false);
});

test("activation keeps its device and actions visible on phone and desktop widths", async ({
  page,
  request,
}, testInfo) => {
  const challenge = await start(request, `Living room television ${randomUUID()}`);
  await openActivation(page, challenge.userCode);
  const approve = page.getByRole("button", { name: "Approve device", exact: true });
  await expect(approve).toBeVisible();
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1280, height: 800 },
  ]) {
    await page.setViewportSize(viewport);
    for (const control of [
      page.getByLabel("Device code", { exact: true }),
      approve,
      page.getByRole("button", { name: "Deny device", exact: true }),
    ]) {
      const bounds = await control.boundingBox();
      expect(bounds).not.toBeNull();
      expect(bounds!.x).toBeGreaterThanOrEqual(0);
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height);
      await expect(control).toBeEnabled();
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
      viewport.width,
    );
    await page.screenshot({
      path: testInfo.outputPath(`activation-${viewport.width}.png`),
      fullPage: true,
    });
  }
});

test("the TV cannot request administration", async ({ request }) => {
  const response = await request.post("/oauth/device_authorization", {
    form: { client_id: "foxytail-tv", scope: "admin" },
  });
  expect(response.status()).toBe(400);
  expect(await response.json()).toEqual({ error: "invalid_scope" });
});
