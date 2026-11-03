import { respondToConfirmation, openScreen } from "./fixtures";
import type { APIRequestContext } from "@playwright/test";
import type { Identity, PairingChallenge, components } from "@foxytail/contracts";
import { test, expect, type Page, type BrowserContext } from "./fixtures";

type Policy = components["schemas"]["PairingPolicy"];
let cookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];

async function openPairingPermissions(page: Page) {
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Devices", exact: true }).click();
  await page.getByRole("button", { name: "Pairing permissions", exact: true }).click();
}

async function settings(page: Page) {
  if (cookies.length) await page.context().addCookies(cookies);
  await page.goto("/");
  if (!cookies.length) {
    await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    cookies = await page.context().cookies();
  }
  const identity: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  const policy: Policy = await (await page.request.get("/api/v1/server/pairing-policy")).json();
  const response = await page.request.put("/api/v1/server/pairing-policy", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { enabled: true, revision: policy.revision, approvers: { mode: "all" } },
  });
  expect(response.status()).toBe(200);
  await openPairingPermissions(page);
  await expect(page.getByLabel("Allow new devices", { exact: true })).toBeChecked();
  return identity;
}

async function start(request: APIRequestContext, name: string): Promise<PairingChallenge> {
  const response = await request.post("/api/v1/auth/device/start", { data: { device_name: name } });
  expect(response.status()).toBe(200);
  return response.json();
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
  await respondToConfirmation(page, true);
  await expect(save).toBeDisabled();
  expect((await (await request.get("/.well-known/media-platform")).json()).pairing_supported).toBe(
    false,
  );
  const blocked = await request.post("/api/v1/auth/device/start", {
    data: { device_name: "Blocked" },
  });
  expect(blocked.status()).toBe(403);
  expect(await blocked.json()).toEqual({ error: "pairing_disabled" });
  expect((await page.request.get("/api/v1/auth/me")).status()).toBe(200);
  const history = page.getByRole("button", { name: "Pairing history", exact: true });
  await history.click();
  const rows = page
    .locator(".pairing-history tbody tr")
    .filter({ hasText: "Pending policy television" });
  await expect(rows).toHaveCount(2);
  await expect(rows.filter({ hasText: "Cancelled" })).toHaveCount(1);
  await expect(page.locator(".pairing-history")).not.toContainText(challenge.device_code);
  await expect(page.locator(".pairing-history")).not.toContainText(challenge.user_code);
  await expect(page.locator(".pairing-history")).not.toContainText(identity.csrf);
  await toggle.check();
  await save.click();
  await expect(save).toBeDisabled();
  const cancelled = await request.post("/api/v1/auth/device/poll", {
    data: { device_code: challenge.device_code },
  });
  expect(cancelled.status()).toBe(200);
  expect(await cancelled.json()).toEqual({ status: "cancelled" });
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
  await respondToConfirmation(page, true);
  await expect(save).toBeDisabled();
  await page.reload();
  await openPairingPermissions(page);
  await expect(page.getByRole("radio", { name: "Selected accounts", exact: true })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "e2e-admin", exact: true })).toBeChecked();
  const current: Policy = await (await page.request.get("/api/v1/server/pairing-policy")).json();
  const update = await page.request.put("/api/v1/server/pairing-policy", {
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
  const cancelled = await request.post("/api/v1/auth/device/cancel", {
    data: { device_code: challenge.device_code },
  });
  expect(cancelled.status()).toBe(204);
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

test("a profile change clears pairing history and administration controls", async ({ page }) => {
  const identity = await settings(page);
  const response = await page.request.post("/api/v1/profiles", {
    headers: { "X-CSRF-Token": identity.csrf },
    data: { name: "Pairing history child", adult: false },
  });
  expect(response.status()).toBe(200);
  const profile: { id: string } = await response.json();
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
  const chooser = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Profiles", exact: true }) })
    .getByRole("combobox", { name: "Profile", exact: true });
  await page.route("**/api/v1/server/pairing-history", async (route) => {
    received();
    await held;
    await route.continue();
  });
  try {
    await page.getByRole("button", { name: "Pairing history", exact: true }).click();
    await pending;
    await page.getByRole("tab", { name: "Profiles", exact: true }).click();
    await chooser.selectOption(profile.id);
    await expect(chooser).toHaveValue(profile.id);
    await expect(page.getByRole("heading", { name: "Device pairing", exact: true })).toHaveCount(0);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
    cookies = [];
  }
  await expect(page.getByRole("button", { name: "Pairing history", exact: true })).toHaveCount(0);
  await expect(page.locator(".pairing-history")).toHaveCount(0);
  await expect(page.getByRole("alert")).toHaveCount(0);
  const current: Identity = await (await page.request.get("/api/v1/auth/me")).json();
  expect(current.profile_id).toBe(profile.id);
  expect(current.admin).toBe(false);
});
