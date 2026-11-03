import { randomUUID } from "node:crypto";
import { test, expect, type Page, openScreen } from "./fixtures";
import type { Identity, PairingChallenge } from "@foxytail/contracts";

async function settings(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await openScreen(page, "Settings");
  await page.getByRole("tab", { name: "Devices", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Devices", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Pair device", exact: true }).click();
  await page
    .getByRole("dialog", { name: "Pair device", exact: true })
    .getByRole("button", { name: "Invitation", exact: true })
    .click();
}

test("an invitation requires explicit consent before a Windows renderer saves the scoped session", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  await settings(page);
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/device/invitations") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create invitation", exact: true }).click();
  const response = await created;
  expect(response.status()).toBe(200);
  const invitation: { id: string; invitation_uri: string; expires_at: string } =
    await response.json();
  await expect(page.getByAltText("Device invitation QR code")).toBeVisible();
  const source = new URL(invitation.invitation_uri);
  expect(source.pathname).toBe("/pair");
  expect(source.search).toBe("");
  const fragment = new URLSearchParams(source.hash.slice(1));
  expect(fragment.get("invitation")).toMatch(/^[a-f0-9]{64}$/);
  const remote = "https://invitation.example";
  const clientContext = await browser.newContext();
  const client = await clientContext.newPage();
  const proxy = await playwright.request.newContext();
  const writes: { serverId: string; origin: string; token: string }[] = [];
  let challenge: PairingChallenge | null = null;
  let paired: Identity | null = null;
  await client.exposeFunction(
    "testInvitationNative",
    async (command: string, args: { serverId: string; origin: string; token: string }) => {
      if (command === "save_credential") writes.push(args);
      return null;
    },
  );
  await client.addInitScript(() => {
    const bridge = window as unknown as { testInvitationNative: () => Promise<unknown> };
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testInvitationNative } });
  });
  await client.route(`${remote}/**`, async (route) => {
    const incoming = route.request();
    const url = new URL(incoming.url());
    const cors = {
      "access-control-allow-origin": new URL(baseURL!).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers":
        "authorization,content-type,x-foxytail-profile,x-foxytail-permissions,x-csrf-token",
      "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
    };
    if (incoming.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    const response = await proxy.fetch(new URL(url.pathname + url.search, baseURL).href, {
      method: incoming.method(),
      headers: { ...incoming.headers(), origin: new URL(baseURL!).origin },
      data: incoming.postDataBuffer() ?? undefined,
    });
    const headers: Record<string, string> = { ...response.headers(), ...cors };
    delete headers["content-length"];
    delete headers["set-cookie"];
    if (url.pathname.endsWith("/invitations/claim") && response.ok()) {
      challenge = await response.json();
      return route.fulfill({
        status: 200,
        headers,
        json: { ...challenge!, verification_uri: `${remote}/activate` },
      });
    }
    if (url.pathname.endsWith("/auth/me") && response.ok()) paired = await response.json();
    return route.fulfill({ status: response.status(), headers, body: await response.body() });
  });
  try {
    await client.goto(baseURL!);
    await client.getByLabel("Server address", { exact: true }).fill(`${remote}/pair${source.hash}`);
    await client.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(client.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
    await page.bringToFront();
    await expect(page.getByRole("heading", { name: "Windows", exact: true })).toBeVisible();
    await expect(page.getByAltText("Device invitation QR code")).toHaveCount(0);
    await expect(page.getByLabel("Administration", { exact: true })).not.toBeChecked();
    await expect(page.getByLabel("Device code", { exact: true })).toHaveValue(challenge!.user_code);
    expect(writes).toHaveLength(0);
    const saved = await client.evaluate(() => localStorage.getItem("foxytail.servers"));
    expect(saved).not.toContain(fragment.get("invitation")!);
    const approved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/device/approve") && response.request().method() === "POST",
    );
    const issued = client.waitForResponse(
      async (response) =>
        response.url() === `${remote}/api/v1/auth/device/poll` &&
        response.status() === 200 &&
        (await response.json()).status === "approved",
    );
    await page.getByRole("button", { name: "Approve device", exact: true }).click();
    expect((await approved).status()).toBe(200);
    await issued;
    await expect(client.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    expect(writes).toHaveLength(1);
    expect(writes[0]!.origin).toBe(remote);
    expect(writes[0]!.serverId).toBe(fragment.get("server_id"));
    expect(paired!.admin).toBe(false);
    expect(paired!.unlocked).toBe(false);
  } finally {
    await clientContext.close();
    await proxy.dispose();
  }
});

test("invitation links remain out of browser requests and history and cancellation prevents claiming", async ({
  page,
  browser,
  baseURL,
}) => {
  await settings(page);
  const created = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/device/invitations") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Create invitation", exact: true }).click();
  const invitation: { id: string; invitation_uri: string } = await (await created).json();
  await expect(page.getByAltText("Device invitation QR code")).toBeVisible();
  await page
    .locator(".device-invitation")
    .screenshot({ path: "test-results/invitation-creator-desktop.png" });
  const source = new URL(invitation.invitation_uri);
  const fragment = new URLSearchParams(source.hash.slice(1));
  const context = await browser.newContext();
  const receiver = await context.newPage();
  const requests: string[] = [];
  receiver.on("request", (request) => requests.push(request.url()));
  try {
    await receiver.setViewportSize({ width: 390, height: 844 });
    await receiver.goto(`${baseURL}/pair${source.hash}`);
    await expect(receiver.getByAltText("Device invitation QR code")).toBeVisible();
    expect(new URL(receiver.url()).hash).toBe("");
    expect(requests.every((url) => !url.includes(fragment.get("invitation")!))).toBe(true);
    expect(requests.some((url) => url.includes("/invitations/claim"))).toBe(false);
    expect(await receiver.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await receiver.screenshot({ path: "test-results/invitation-link-phone.png" });
    const cancelled = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/invitations/${invitation.id}`) &&
        response.request().method() === "DELETE",
    );
    await page.getByRole("button", { name: "Cancel invitation", exact: true }).click();
    expect((await cancelled).status()).toBe(204);
    await expect(page.getByAltText("Device invitation QR code")).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Create invitation", exact: true }),
    ).toBeEnabled();
    const rejected = await receiver.request.post(
      `${baseURL}/api/v1/auth/device/invitations/claim`,
      {
        data: {
          server_id: fragment.get("server_id"),
          invitation_code: fragment.get("invitation"),
          device_name: `Cancelled ${randomUUID()}`,
        },
      },
    );
    expect(rejected.ok()).toBe(false);
    await receiver.reload();
    await expect(receiver.getByRole("alert")).toContainText("Ask for a new invitation");
  } finally {
    await context.close();
  }
});
