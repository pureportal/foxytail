import { expect } from "../fixtures";
import type { Browser, Page, PlaywrightWorkerArgs } from "@playwright/test";
import type { Identity } from "../../../packages/contracts/src/index";

interface DeviceTokens {
  access_token: string;
  refresh_token: string;
  session_id: string;
}

export interface RefreshAttempt {
  request: Record<string, string>;
  response: DeviceTokens | null;
  status: number;
}

interface ClaimedInvitation {
  serverId: string;
  deviceCode: string;
  userCode: string;
}

export async function renderer(
  browser: Browser,
  playwright: PlaywrightWorkerArgs["playwright"],
  baseURL: string,
  owner: Page,
  save: (token: string) => Promise<void>,
  interruption?: {
    beforeMe?: () => Promise<void>;
    remove?: () => Promise<void>;
    beforeReplace?: (value: string) => Promise<void>;
    dropRefreshReply?: (attempt: RefreshAttempt) => Promise<boolean>;
  },
  prepare?: (client: Page) => Promise<void>,
) {
  const remote = "https://pairing.example";
  const { csrf } = (await (await owner.request.get("/api/v1/me")).json()) as Identity;
  const invited = await owner.request.post("/api/v1/device-invitations", {
    headers: { "X-CSRF-Token": csrf },
  });
  expect(invited.status()).toBe(201);
  const invitation = new URL(((await invited.json()) as { invitationUri: string }).invitationUri);
  const context = await browser.newContext();
  const proxy = await playwright.request.newContext();
  const client = await context.newPage();
  let challenge: ClaimedInvitation | null = null;
  let identity: Identity | null = null;
  let polls = 0;
  let stored: string | null = null;
  const refreshes: RefreshAttempt[] = [];
  const writes: { serverId: string; origin: string }[] = [];
  await client.exposeFunction(
    "testNativePairing",
    async (
      command: string,
      args: { serverId: string; origin: string; token?: string; expected?: string },
    ) => {
      if (command === "read_credential") return stored;
      if (command === "save_credential") {
        expect(args.origin).toBe(remote);
        expect(args.serverId).toBe(challenge?.serverId);
        expect(typeof args.token).toBe("string");
        writes.push({ serverId: args.serverId, origin: args.origin });
        await save(args.token!);
        stored = args.token!;
      }
      if (command === "replace_credential") {
        expect(args.origin).toBe(remote);
        expect(args.serverId).toBe(challenge?.serverId);
        await interruption?.beforeReplace?.(args.token!);
        if (stored !== args.expected) return false;
        stored = args.token!;
        return true;
      }
      if (command === "forget_credential") {
        await interruption?.remove?.();
        stored = null;
      }
      return null;
    },
  );
  await client.addInitScript(() => {
    const bridge = window as unknown as { testNativePairing: () => Promise<unknown> };
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativePairing } });
  });
  await client.route(`${remote}/**`, async (route) => {
    const incoming = route.request();
    const url = new URL(incoming.url());
    const cors = {
      "access-control-allow-origin": new URL(baseURL).origin,
      "access-control-allow-credentials": "true",
      "access-control-allow-headers":
        "authorization,content-type,x-foxytail-profile,x-foxytail-permissions,x-csrf-token",
      "access-control-allow-methods": "GET,POST,PUT,DELETE,OPTIONS",
    };
    if (incoming.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
    if (url.pathname === "/api/v1/me") await interruption?.beforeMe?.();
    const response = await proxy.fetch(new URL(url.pathname + url.search, baseURL).href, {
      method: incoming.method(),
      headers: { ...incoming.headers(), origin: new URL(baseURL).origin },
      data: incoming.postDataBuffer() ?? undefined,
      maxRedirects: 0,
    });
    const headers: Record<string, string> = { ...response.headers(), ...cors };
    delete headers["content-length"];
    delete headers["set-cookie"];
    if (url.pathname === "/oauth/token") {
      const form = Object.fromEntries(new URLSearchParams(incoming.postData() ?? ""));
      if (form.grant_type === "refresh_token") {
        const attempt = {
          request: form,
          response: response.ok() ? ((await response.json()) as DeviceTokens) : null,
          status: response.status(),
        };
        refreshes.push(attempt);
        if (await interruption?.dropRefreshReply?.(attempt)) return route.abort("failed");
      } else polls++;
    }
    if (url.pathname === "/api/v1/device-invitations/claim" && response.ok()) {
      challenge = (await response.json()) as ClaimedInvitation;
      return route.fulfill({
        status: response.status(),
        headers,
        json: { ...challenge, verificationUri: `${remote}/activate` },
      });
    }
    if (url.pathname === "/api/v1/me" && response.ok())
      identity = (await response.json()) as Identity;
    await route.fulfill({ status: response.status(), headers, body: await response.body() });
  });
  await prepare?.(client);
  await client.goto(baseURL);
  await client.getByLabel("Server address").fill(`${remote}/pair${invitation.hash}`);
  await client.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(client.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
  return {
    client,
    writes,
    proxy,
    challenge: () => challenge!,
    identity: () => identity!,
    polls: () => polls,
    stored: () => stored,
    refreshes,
    origin: remote,
    close: async () => {
      await context.close();
      await proxy.dispose();
    },
  };
}
