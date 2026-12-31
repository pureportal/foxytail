import type { Page } from "@playwright/test";
import type { AmbientSettings } from "../../../packages/features/src/ambient-light.ts";
import { layoutFixture } from "./layout-fixture";

const origin = "https://desktop.example";
const serverId = "11111111-2222-4333-8444-555555555555";

type Ambient = {
  settings: string;
  saved: string[];
  paints: { controllerId: string; runs: [number, number, number][] }[];
};

declare global {
  interface Window {
    testAmbient: Ambient;
  }
}

export async function desktopFixture(page: Page, ambient: AmbientSettings | null = null) {
  const unhandled = await layoutFixture(page);
  let reported: unknown = null;
  let revision = 0;
  await page.route(`${origin}/**`, async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.startsWith("/api/v1/device-settings/")) {
      if (route.request().method() === "GET") return route.fulfill({ json: reported });
      const input = route.request().postDataJSON();
      reported = {
        platform: input.platform,
        settings: { ...(reported as { settings?: object } | null)?.settings, ...input.settings },
        revision: ++revision,
        bufferLimited: false,
      };
      return route.fulfill({ json: reported });
    }
    if (url.pathname.startsWith("/api/v1/")) return route.fallback();
    if (url.pathname === "/.well-known/media-platform")
      return route.fulfill({
        json: { server_id: serverId, api_version: "1", display_name: "Desk", version: "0.0.0" },
      });
    const response = await route.fetch({
      url: new URL(url.pathname + url.search, "http://127.0.0.1:43994").href.replace(
        "43994",
        process.env.E2E_PORT!,
      ),
    });
    return route.fulfill({ response });
  });
  await page.addInitScript(
    ({ origin, serverId, settings }) => {
      const now = Date.now();
      const credential = JSON.stringify({
        client_id: "foxytail-windows",
        server_id: serverId,
        session_id: "66666666-7777-4888-8999-aaaaaaaaaaaa",
        access_token: "a".repeat(64),
        refresh_token: "b".repeat(64),
        access_expires_at: new Date(now + 3_600_000).toISOString(),
        refresh_expires_at: new Date(now + 86_400_000).toISOString(),
        server_time: new Date(now).toISOString(),
      });
      localStorage.setItem(
        "foxytail.servers",
        JSON.stringify([{ origin, server_id: serverId, name: "Desk" }]),
      );
      const ambient: Ambient = { settings, saved: [], paints: [] };
      window.testAmbient = ambient;
      const delays = Array.from({ length: 60 }, (_, index) => 14 + Math.sin(index / 4) * 3);
      let callback = 1;
      let captured = 0;
      const invoke = async (command: string, args: Record<string, unknown> = {}) => {
        switch (command) {
          case "read_credential":
            return credential;
          case "replace_credential":
            return true;
          case "offline_entries":
            return [];
          case "offline_settings":
            return null;
          case "offline_storage":
            return { used: 0, free: 50_000_000_000 };
          case "ambient_settings":
            return ambient.settings;
          case "ambient_configure":
            ambient.settings = args.settings as string;
            ambient.saved.push(ambient.settings);
            return null;
          case "ambient_discover":
            return [
              { name: "Living room TV", host: "192.168.1.40" },
              { name: "Desk lamp", host: "192.168.1.41" },
            ];
          case "ambient_inspect":
            if (args.host === "192.168.1.99") throw "ambient_unreachable";
            return { name: "Living room TV", ledCount: 100, rgbw: false, matrix: null };
          case "ambient_paint":
            ambient.paints.push(args as Ambient["paints"][number]);
            return null;
          case "ambient_reach":
            return { roundTripMs: 4, refreshRate: 82, signal: 88, receiving: true };
          case "ambient_stats": {
            captured++;
            const strips = Object.fromEntries(
              (JSON.parse(ambient.settings).controllers as { id: string }[]).map(({ id }) => [
                id,
                Array.from({ length: 100 }, (_, led) => [
                  Math.round(127 + 127 * Math.sin(led / 16 + captured / 5)),
                  Math.round(127 + 127 * Math.sin(led / 16 + 2 + captured / 5)),
                  Math.round(127 + 127 * Math.sin(led / 16 + 4 + captured / 5)),
                ]).flat(),
              ]),
            );
            return {
              captured: 60,
              sent: 60,
              missed: 0,
              captureMs: 1.2,
              colorsMs: 0.4,
              latencyMs: delays[captured % delays.length],
              slowestMs: 17,
              history: delays,
              flash: null,
              strips,
            };
          }
          case "plugin:event|listen":
            return args.handler;
        }
        return null;
      };
      Object.assign(window, {
        __TAURI_EVENT_PLUGIN_INTERNALS__: { unregisterListener: () => undefined },
        __TAURI_INTERNALS__: {
          invoke,
          transformCallback: () => callback++,
          metadata: { currentWindow: { label: "main" }, currentWebview: { label: "main" } },
        },
      });
    },
    { origin, serverId, settings: ambient ? JSON.stringify(ambient) : "" },
  );
  return {
    unhandled,
    async openAmbientLight() {
      await page.goto(origin);
      await page
        .getByRole("navigation", { name: "Main", exact: true })
        .getByRole("button", { name: "Settings", exact: true })
        .click();
      await page.getByRole("tab", { name: "Ambient light", exact: true }).click();
    },
    settings: () =>
      page.evaluate(() => JSON.parse(window.testAmbient.settings)) as Promise<AmbientSettings>,
    painted: () => page.evaluate(() => window.testAmbient.paints.at(-1)?.runs ?? []),
  };
}
