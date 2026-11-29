import { test, expect, openScreen, type Page } from "./fixtures";
import type { Identity } from "../../packages/contracts/src/index";
import { renderer } from "./support/device-renderer";

test.use({ viewport: { width: 1280, height: 860 } });

async function administrator(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  const signedIn = page.waitForResponse(
    (response) => response.url().endsWith("/auth/login") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  return (await (await signedIn).json()) as Identity;
}

async function desktopShell(client: Page) {
  await client.addInitScript(() => {
    const shell = window as unknown as {
      __TAURI_INTERNALS__: Record<string, unknown> & {
        invoke: (command: string, args?: Record<string, unknown>) => Promise<unknown>;
      };
      __TAURI_EVENT_PLUGIN_INTERNALS__: unknown;
      testDesktop: { offline: unknown; ambient: string | null };
    };
    const native = shell.__TAURI_INTERNALS__.invoke;
    const state = { offline: null as unknown, ambient: null as string | null };
    let nextCallback = 1;
    shell.testDesktop = state;
    shell.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    Object.assign(shell.__TAURI_INTERNALS__, {
      transformCallback: () => nextCallback++,
      invoke: async (command: string, args: Record<string, unknown> = {}) => {
        switch (command) {
          case "offline_entries":
            return [];
          case "offline_settings":
            return state.offline;
          case "offline_update_settings":
            state.offline = args.settings;
            return null;
          case "offline_storage":
            return { used: 0, free: 50_000_000_000 };
          case "ambient_settings":
            return state.ambient;
          case "ambient_configure":
            state.ambient = args.settings as string;
            return null;
          case "plugin:event|listen":
            return args.handler;
          case "plugin:event|unlisten":
            return null;
        }
        return native(command, args);
      },
    });
  });
}

test("Windows reports its device settings and applies changes made by an administrator", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const identity = await administrator(page);
  const headers = { "X-CSRF-Token": identity.csrf };
  const connection = await renderer(
    browser,
    playwright,
    baseURL!,
    async () => undefined,
    undefined,
    desktopShell,
  );
  const client = connection.client;
  try {
    const approved = await page.request.post("/api/v1/auth/device/approve", {
      headers,
      data: { user_code: connection.challenge().user_code, administration: false },
    });
    expect(approved.ok()).toBeTruthy();
    await expect.poll(() => connection.identity()?.session_id).toBeTruthy();
    const route = `/api/v1/devices/${connection.identity().session_id}/settings`;
    await expect
      .poll(async () => {
        const response = await page.request.get(route);
        const saved = response.ok() ? await response.json() : null;
        return saved && [saved.platform, Object.keys(saved.settings).sort()];
      })
      .toEqual(["windows", ["ambient", "offline", "playback"]]);

    const saved = await (await page.request.get(route)).json();
    const updated = await page.request.put(route, {
      headers,
      data: {
        playback: { ...saved.settings.playback, buffer_behind: 0, max_quality: 720 },
        offline: { ...saved.settings.offline, smart_downloads: false },
      },
    });
    expect(updated.ok()).toBeTruthy();
    await client.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect
      .poll(() =>
        client.evaluate(() => {
          const stored = JSON.parse(localStorage.getItem("foxytail.player.preferences") ?? "{}");
          const desktop = (window as unknown as { testDesktop: { offline: unknown } }).testDesktop;
          return {
            bufferBehind: stored.bufferBehind,
            maxQuality: stored.maxQuality,
            offline: desktop.offline,
          };
        }),
      )
      .toMatchObject({
        bufferBehind: 0,
        maxQuality: 720,
        offline: { smart_downloads: false },
      });

    await openScreen(client, "Settings");
    await client.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await client.getByRole("button", { name: "Continue", exact: true }).click();
    await client.getByRole("tab", { name: "Playback", exact: true }).click();
    const playback = client.getByRole("tabpanel", { name: "Playback", exact: true });
    await expect(playback.getByRole("combobox", { name: "Keep behind", exact: true })).toHaveValue(
      "0",
    );
    await playback.getByRole("combobox", { name: "Keep behind", exact: true }).selectOption("60");
    await expect
      .poll(async () => (await (await page.request.get(route)).json()).settings.playback)
      .toMatchObject({ buffer_behind: 60, max_quality: 720 });
  } finally {
    await connection.close();
  }
});

test("a shared Windows device opens its settings only after an administrator approves", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const identity = await administrator(page);
  const connection = await renderer(
    browser,
    playwright,
    baseURL!,
    async () => undefined,
    undefined,
    desktopShell,
  );
  const client = connection.client;
  try {
    const approved = await page.request.post("/api/v1/auth/device/approve", {
      headers: { "X-CSRF-Token": identity.csrf },
      data: { user_code: connection.challenge().user_code, viewers: [identity.account_id] },
    });
    expect(approved.ok()).toBeTruthy();
    await client.getByRole("button", { name: "e2e-admin", exact: true }).click();
    await client.getByRole("button", { name: "Start", exact: true }).click();
    await openScreen(client, "Settings");
    await expect(client.getByRole("tab")).toHaveCount(0);
    await client.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await client.getByRole("button", { name: "Continue", exact: true }).click();
    await expect(client.getByRole("tab")).toHaveText(["Playback", "Ambient light"]);
    await expect(
      client
        .getByRole("tabpanel", { name: "Playback", exact: true })
        .getByRole("combobox", { name: "Keep behind", exact: true }),
    ).toBeVisible();
  } finally {
    await connection.close();
  }
});
