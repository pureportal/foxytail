import {
  respondToConfirmation,
  openScreen,
  openSettingsPage,
  showAdvancedSettings,
  enterCredentials,
} from "./fixtures";
import type { APIRequestContext } from "@playwright/test";
import type { Identity, components } from "@foxytail/contracts";
import { deviceCodeGrant } from "@foxytail/sdk";
import {
  test,
  expect,
  type Page,
  type BrowserContext,
  createAccount,
  switchAccount,
} from "./fixtures";

type Policy = components["schemas"]["PairingPolicy"];
let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

async function openPairingPermissions(page: Page) {
  await openScreen(page, "Settings");
  await showAdvancedSettings(page);
  await openSettingsPage(page, "Devices");
}

async function settings(page: Page) {
  if (cookies.length) await page.context().addCookies(cookies);
  await page.goto("/");
  if (!cookies.length) {
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    cookies = await page.context().cookies();
  }
  const identity: Identity = await (await page.request.get("/api/v1/me")).json();
  const policy: Policy = await (await page.request.get("/api/v1/settings/pairing")).json();
  const response = await page.request.put("/api/v1/settings/pairing", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { enabled: true, revision: policy.revision, approvers: { mode: "all" } },
  });
  expect(response.status()).toBe(200);
  await openPairingPermissions(page);
  await expect(page.getByLabel("Allow new devices", { exact: true })).toBeChecked();
  return identity;
}

function policySaved(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/settings/pairing") && response.request().method() === "PUT",
  );
}

function authorize(request: APIRequestContext, name: string) {
  return request.post("/oauth/device_authorization", {
    form: { client_id: "foxytail-tv", device_name: name, scope: "playback" },
  });
}

async function start(request: APIRequestContext, name: string) {
  const response = await authorize(request, name);
  expect(response.status()).toBe(200);
  const challenge: { device_code: string; user_code: string } = await response.json();
  return { deviceCode: challenge.device_code, userCode: challenge.user_code };
}

test("disabling enrollment needs consent, cancels pending codes and preserves established devices", async ({
  page,
  request,
}) => {
  const identity = await settings(page);
  const challenge = await start(request, "Pending policy television");
  const toggle = page.getByLabel("Allow new devices", { exact: true });
  const save = page.getByRole("button", { name: "Save pairing settings", exact: true });
  await toggle.uncheck();
  await save.click();
  await respondToConfirmation(page, false);
  await expect(save).toBeEnabled();
  expect((await (await request.get("/.well-known/media-platform")).json()).pairing_supported).toBe(
    true,
  );
  await save.click();
  const disabled = policySaved(page);
  await respondToConfirmation(page, true);
  await disabled;
  await expect(save).toBeDisabled();
  expect((await (await request.get("/.well-known/media-platform")).json()).pairing_supported).toBe(
    false,
  );
  const blocked = await authorize(request, "Blocked");
  expect(blocked.status()).toBe(400);
  expect(await blocked.json()).toEqual({ error: "unauthorized_client" });
  expect((await page.request.get("/api/v1/me")).status()).toBe(200);
  const history = page.getByRole("button", { name: "Pairing history", exact: true });
  await history.click();
  const rows = page
    .locator(".pairing-history tbody tr")
    .filter({ hasText: "Pending policy television" });
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Cancelled" })).toHaveCount(1);
  await expect(page.locator(".pairing-history")).not.toContainText(challenge.deviceCode);
  await expect(page.locator(".pairing-history")).not.toContainText(challenge.userCode);
  await expect(page.locator(".pairing-history")).not.toContainText(identity.csrf);
  await toggle.check();
  const enabled = policySaved(page);
  await save.click();
  await enabled;
  await expect(save).toBeDisabled();
  const cancelled = await request.post("/oauth/token", {
    form: {
      client_id: "foxytail-tv",
      grant_type: deviceCodeGrant,
      device_code: challenge.deviceCode,
    },
  });
  expect(cancelled.status()).toBe(400);
  expect(await cancelled.json()).toEqual({ error: "access_denied" });
});

test("selected approvers persist and stale settings recover without overwriting a newer policy", async ({
  page,
}) => {
  const identity = await settings(page);
  const save = page.getByRole("button", { name: "Save pairing settings", exact: true });
  await page.getByRole("radio", { name: "Selected accounts", exact: true }).check();
  await expect(save).toBeDisabled();
  await page.getByRole("checkbox", { name: "e2e-admin", exact: true }).check();
  await save.click();
  const saved = policySaved(page);
  await respondToConfirmation(page, true);
  await saved;
  await expect(save).toBeDisabled();
  await page.reload();
  await openPairingPermissions(page);
  await expect(page.getByRole("radio", { name: "Selected accounts", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "e2e-admin", exact: true })).toBeChecked();
  const current: Policy = await (await page.request.get("/api/v1/settings/pairing")).json();
  const update = await page.request.put("/api/v1/settings/pairing", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { ...current, enabled: false },
  });
  expect(update.status()).toBe(200);
  await page.getByRole("radio", { name: "All accounts", exact: true }).check();
  await save.click();
  await expect(page.getByRole("alert")).toContainText(
    "Pairing settings changed. Refresh them before saving.",
  );
  await page.getByRole("button", { name: "Refresh pairing settings", exact: true }).click();
  await expect(page.getByLabel("Allow new devices", { exact: true })).not.toBeChecked();
  await expect(page.getByRole("radio", { name: "Selected accounts", exact: true })).toBeChecked();
  await expect(save).toBeDisabled();
});

test("pairing controls and lazy history fit a narrow viewport", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await settings(page);
  const challenge = await start(request, "Living room television with a longer name");
  const cancelled = await request.post("/api/v1/device-pairings/cancel", {
    data: { deviceCode: challenge.deviceCode },
  });
  expect(cancelled.status()).toBe(200);
  await page.getByRole("button", { name: "Pairing history", exact: true }).click();
  await expect(page.locator(".pairing-history")).toContainText(
    "Living room television with a longer name",
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(
    true,
  );
  await page
    .locator(".pairing-settings")
    .screenshot({ path: "test-results/pairing-policy-mobile.png" });
});

test("switching accounts clears pairing history and administration controls", async ({ page }) => {
  const identity = await settings(page);
  const account = await createAccount(page, identity.csrf, {
    name: "Pairing history child",
  });
  await page.reload();
  await openPairingPermissions(page);
  await expect(page.getByLabel("Allow new devices", { exact: true })).toBeVisible();
  let release!: () => void;
  let received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const pending = new Promise<void>((resolve) => {
    received = resolve;
  });
  await page.route("**/api/v1/pairing-events", async (route) => {
    received();
    await held;
    await route.continue();
  });
  try {
    await page.getByRole("button", { name: "Pairing history", exact: true }).click();
    await pending;
    await switchAccount(page, account);
    await expect(page.getByRole("heading", { name: "Device pairing", exact: true })).toHaveCount(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    cookies = [];
  }
  await expect(page.getByRole("button", { name: "Pairing history", exact: true })).toHaveCount(0);
  await expect(page.locator(".pairing-history")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  const current: Identity = await (await page.request.get("/api/v1/me")).json();
  expect(current.accountId).toBe(account.id);
  expect(current.admin).toBe(false);
});
