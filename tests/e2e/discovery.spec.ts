import { test, expect } from "./fixtures";

const serverId = "00000000-0000-4000-8000-000000000001";
const candidate = { server_id: serverId, origin: "https://media.example", name: "Home" };

test("desktop discovery only fills the address until explicit HTTPS verification and pairing", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript((server) => {
    Object.assign(window, {
      discoveryCalls: [],
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => {
          if (!command.startsWith("plugin:window|"))
            if (!command.startsWith("offline_"))
              (window as unknown as { discoveryCalls: string[] }).discoveryCalls.push(command);
          return command === "discover_servers" ? [server] : null;
        },
      },
    });
  }, candidate);
  const requests: string[] = [];
  const headers = {
    "access-control-allow-origin": new URL(baseURL!).origin,
    "access-control-allow-credentials": "true",
  };
  await page.route("https://media.example/**", async (route) => {
    const request = route.request();
    requests.push(new URL(request.url()).pathname);
    expect(request.headers().authorization).toBeUndefined();
    if (request.url().endsWith("/.well-known/media-platform"))
      await route.fulfill({
        json: { server_id: serverId, display_name: "Home", api_version: "1" },
        headers,
      });
    else
      await route.fulfill({
        json: {
          server_id: serverId,
          device_code: "a".repeat(64),
          user_code: "ABCDEF12",
          verification_uri: "https://media.example/activate",
          interval: 5,
          expires_at: new Date(Date.now() + 300000).toISOString(),
        },
        headers,
      });
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Find servers", exact: true })).toBeVisible();
  expect(
    await page.evaluate(() => (window as unknown as { discoveryCalls: string[] }).discoveryCalls),
  ).toEqual([]);
  await page.getByRole("button", { name: "Find servers", exact: true }).click();
  const discovered = page.getByRole("list", { name: "Discovered servers" });
  await discovered.getByRole("button").click();
  await expect(page.getByLabel("Server address")).toHaveValue(candidate.origin);
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => localStorage.getItem("foxytail.servers"))).toBeNull();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
  expect(requests).toEqual(["/.well-known/media-platform", "/api/v1/auth/device/start"]);
  expect(
    await page.evaluate(() => (window as unknown as { discoveryCalls: string[] }).discoveryCalls),
  ).toEqual(["discover_servers", "read_credential"]);
});

test("a forged discovery identity is rejected before credential lookup or saving", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript((server) => {
    Object.assign(window, {
      discoveryCalls: [],
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => {
          if (!command.startsWith("plugin:window|"))
            if (!command.startsWith("offline_"))
              (window as unknown as { discoveryCalls: string[] }).discoveryCalls.push(command);
          return command === "discover_servers" ? [server] : null;
        },
      },
    });
  }, candidate);
  await page.route("https://media.example/.well-known/media-platform", (route) =>
    route.fulfill({
      json: {
        server_id: "00000000-0000-4000-8000-000000000002",
        display_name: "Spoof",
        api_version: "1",
      },
      headers: {
        "access-control-allow-origin": new URL(baseURL!).origin,
        "access-control-allow-credentials": "true",
      },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Find servers", exact: true }).click();
  await page.getByRole("list", { name: "Discovered servers" }).getByRole("button").click();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Server identity does not match the discovered server",
  );
  expect(await page.evaluate(() => localStorage.getItem("foxytail.servers"))).toBeNull();
  expect(
    await page.evaluate(() => (window as unknown as { discoveryCalls: string[] }).discoveryCalls),
  ).toEqual(["discover_servers"]);
  await expect(page.getByRole("heading", { name: "Connect to server", exact: true })).toBeVisible();
});

test("conflicting discovery identities cannot be selected while other addresses remain usable", async ({
  page,
}) => {
  const other = { ...candidate, origin: "https://other.example", name: "Other server" };
  await page.addInitScript(
    ({ server, other }) => {
      Object.assign(window, {
        __TAURI_INTERNALS__: {
          invoke: async (command: string) =>
            command === "discover_servers"
              ? [server, { ...server, server_id: "00000000-0000-4000-8000-000000000002" }, other]
              : null,
        },
      });
    },
    { server: candidate, other },
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Find servers", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    `Conflicting server identities for ${candidate.origin}`,
  );
  const servers = page.getByRole("list", { name: "Discovered servers" });
  await expect(servers.getByRole("button")).toHaveCount(1);
  await expect(servers).toContainText(other.origin);
  await servers.getByRole("button").click();
  await expect(page.getByLabel("Server address")).toHaveValue(other.origin);
  expect(await page.evaluate(() => localStorage.getItem("foxytail.servers"))).toBeNull();
});

test("cancelled desktop discovery cannot publish delayed results and can search again", async ({
  page,
}) => {
  await page.addInitScript((server) => {
    let searches = 0;
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: async (command: string) => {
          if (command === "discover_servers") {
            if (++searches > 1) return [];
            return new Promise((resolve) =>
              Object.assign(window, { releaseDiscovery: () => resolve([server]) }),
            );
          }
          return null;
        },
      },
    });
  }, candidate);
  await page.goto("/");
  await page.getByRole("button", { name: "Find servers", exact: true }).click();
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Cancel search", exact: true }).click();
  await expect(page.getByRole("button", { name: "Find servers", exact: true })).toBeEnabled();
  await page.evaluate(() =>
    (window as unknown as { releaseDiscovery: () => void }).releaseDiscovery(),
  );
  await expect(page.getByRole("list", { name: "Discovered servers" })).toHaveCount(0);
  await expect(page.getByLabel("Server address")).toHaveValue("");
  await page.getByRole("button", { name: "Find servers", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "No servers found" })).toHaveText(
    "No servers found. Enter a server URL.",
  );
});
