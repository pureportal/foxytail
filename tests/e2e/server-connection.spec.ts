import { test, expect } from "./fixtures";

test("web sign-in and the server chooser show the local address", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
  await expect(page.getByLabel("Server address")).toHaveValue(/^http:\/\/127\.0\.0\.1:\d+$/);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
});

test("local connections and saved connections use the web proxy", async ({ page, baseURL }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  const address = await page.getByLabel("Server address").inputValue();
  const discovery = page.waitForRequest("**/.well-known/media-platform");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  expect(new URL((await discovery).url()).origin).toBe(new URL(baseURL!).origin);
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  const saved = page.getByRole("list", { name: "Saved servers" });
  await expect(saved).toContainText(address);
  const reconnect = page.waitForRequest("**/.well-known/media-platform");
  await saved.getByRole("button").first().click();
  expect(new URL((await reconnect).url()).origin).toBe(new URL(baseURL!).origin);
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await page.getByRole("button", { name: /^Forget / }).click();
  await expect(saved).toHaveCount(0);
});

test("an HTTPS address for the local HTTP server offers an explicit correction", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  const field = page.getByLabel("Server address");
  const address = await field.inputValue();
  let requests = 0;
  page.on("request", (request) => {
    if (request.url().endsWith("/.well-known/media-platform")) requests++;
  });
  await field.fill(address.replace("http:", "https:"));
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText(
    `This server uses HTTP. Connect to ${address}.`,
  );
  await expect(field).toHaveAttribute("aria-invalid", "true");
  expect(requests).toBe(0);
  await page.getByRole("button", { name: "Use HTTP", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  expect(requests).toBe(1);
});

test("failed discovery stays in the form and can be retried", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await page.route("**/.well-known/media-platform", (route) => route.abort(), { times: 1 });
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Could not reach the server. Check the address and that the server is running.",
  );
  await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
});

test("pending discovery prevents duplicate connections", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  let release!: () => void;
  let received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const responseReady = new Promise<void>((resolve) => {
    received = resolve;
  });
  let requests = 0;
  await page.route("**/.well-known/media-platform", async (route) => {
    requests++;
    received();
    await held;
    await route.continue();
  });
  try {
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await responseReady;
    await expect(page.getByRole("button", { name: "Connecting…", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Server address")).toBeDisabled();
    await page.locator("form").evaluate((form: HTMLFormElement) => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(requests).toBe(1);
    release();
    await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
    expect(requests).toBe(1);
  } finally {
    release();
    await page.unrouteAll({ behavior: "wait" });
  }
});

test("an invalid discovery response does not save a server", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await page.route("**/.well-known/media-platform", (route) =>
    route.fulfill({ status: 200, contentType: "text/html", body: "<html>Not Foxytail</html>" }),
  );
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "This address did not return a Foxytail server. Check the address.",
  );
  await expect(page.getByRole("list", { name: "Saved servers" })).toHaveCount(0);
});

test("desktop pairing keeps failures visible and permits a retry", async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: async () => null } });
  });
  await page.goto("/");
  const field = page.getByLabel("Server address");
  await expect(field).toHaveValue("");
  await field.fill("http://127.0.0.1:43990");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Enter an HTTPS server URL");

  const serverId = "00000000-0000-4000-8000-000000000001";
  const headers = {
    "access-control-allow-origin": new URL(baseURL!).origin,
    "access-control-allow-credentials": "true",
  };
  await page.route("https://media.example/.well-known/media-platform", (route) =>
    route.fulfill({
      json: { server_id: serverId, display_name: "Home", api_version: "1" },
      headers,
    }),
  );
  await page.route("https://media.example/api/v1/auth/device/start", (route) => route.abort(), {
    times: 1,
  });
  await field.fill("https://media.example");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Could not reach the server. Check the address and that the server is running.",
  );
  await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
  await page.route("https://media.example/api/v1/auth/device/start", (route) =>
    route.fulfill({
      json: {
        server_id: serverId,
        device_code: "a".repeat(64),
        user_code: "ABCDEF12",
        verification_uri: "https://media.example/activate",
        interval: 5,
        expires_at: new Date(Date.now() + 300_000).toISOString(),
      },
      headers,
    }),
  );
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
  await expect(page.getByText("ABCDEF12", { exact: true })).toBeVisible();
});

for (const outcome of ["denied", "expired"] as const) {
  test(`desktop ${outcome} pairing returns to a recoverable connection form`, async ({
    page,
    baseURL,
  }) => {
    const calls: string[] = [];
    await page.exposeFunction("testNativePairing", async (command: string) => {
      if (!command.startsWith("plugin:window|") && !command.startsWith("offline_"))
        calls.push(command);
      return null;
    });
    await page.addInitScript(() => {
      const bridge = window as unknown as { testNativePairing: () => Promise<unknown> };
      Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativePairing } });
    });
    const serverId = "00000000-0000-4000-8000-000000000005";
    const headers = {
      "access-control-allow-origin": new URL(baseURL!).origin,
      "access-control-allow-credentials": "true",
    };
    await page.route("https://pair.example/.well-known/media-platform", (route) =>
      route.fulfill({
        headers,
        json: { server_id: serverId, display_name: "Home", api_version: "1" },
      }),
    );
    let starts = 0;
    await page.route("https://pair.example/api/v1/auth/device/start", (route) => {
      starts++;
      return route.fulfill({
        headers,
        json: {
          server_id: serverId,
          device_code: "c".repeat(64),
          user_code: starts === 1 ? "ABCDEF12" : "ABCDEF34",
          verification_uri: "https://pair.example/activate",
          interval: 1,
          expires_at: new Date(Date.now() + 300000).toISOString(),
        },
      });
    });
    let polls = 0;
    await page.route("https://pair.example/api/v1/auth/device/poll", (route) => {
      polls++;
      return route.fulfill({
        headers,
        status: outcome === "denied" ? 200 : 400,
        json: outcome === "denied" ? { status: "denied" } : { error: "expired_token" },
      });
    });
    await page.goto("/");
    await page.getByLabel("Server address").fill("https://pair.example");
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Connect to server", exact: true }),
    ).toBeVisible();
    await expect(page.getByRole("alert")).toHaveText(
      outcome === "denied"
        ? "Device was denied. Connect again to request access."
        : "Device code expired. Connect again to get a new code.",
    );
    expect(polls).toBe(1);
    await expect(page.getByRole("button", { name: "Cancel", exact: true })).toHaveCount(0);
    expect(calls).toEqual(["read_credential"]);
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByText("ABCDEF34", { exact: true })).toBeVisible();
    expect(starts).toBe(2);
    expect(calls).toEqual(["read_credential", "read_credential"]);
  });
}

test("desktop activation uses the native browser action and recovers after an opening failure", async ({
  page,
  baseURL,
}) => {
  const calls: { command: string; args?: { url?: string } }[] = [];
  let fail = true;
  await page.exposeFunction(
    "testActivationInvoke",
    async (command: string, args?: { url?: string }) => {
      calls.push({ command, args });
      if (command === "open_activation" && fail) {
        fail = false;
        throw new Error("The activation page could not be opened. Try again.");
      }
      return null;
    },
  );
  await page.addInitScript(() => {
    const bridge = window as unknown as { testActivationInvoke: () => Promise<unknown> };
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testActivationInvoke } });
  });
  const serverId = "00000000-0000-4000-8000-000000000006";
  const headers = {
    "access-control-allow-origin": new URL(baseURL!).origin,
    "access-control-allow-credentials": "true",
  };
  await page.route("https://lan.example/.well-known/media-platform", (route) =>
    route.fulfill({
      headers,
      json: { server_id: serverId, display_name: "Home", api_version: "1" },
    }),
  );
  await page.route("https://lan.example/api/v1/auth/device/start", (route) =>
    route.fulfill({
      headers,
      json: {
        server_id: serverId,
        device_code: "d".repeat(64),
        user_code: "ABCDEF12",
        verification_uri: "https://public.example:8443/activate",
        interval: 5,
        expires_at: new Date(Date.now() + 300000).toISOString(),
      },
    }),
  );
  await page.route("https://lan.example/api/v1/auth/device/poll", (route) =>
    route.fulfill({ headers, json: { status: "pending" } }),
  );
  await page.goto("/");
  await page.getByLabel("Server address").fill("https://lan.example");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  const link = page.getByRole("link", {
    name: "https://public.example:8443/activate",
    exact: true,
  });
  await expect(link).toHaveAttribute("href", "https://public.example:8443/activate?code=ABCDEF12");
  await link.click();
  await expect(page.getByRole("alert")).toContainText(
    "The activation page could not be opened. Try again.",
  );
  await link.click();
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect
    .poll(() => calls.filter((call) => call.command === "open_activation"))
    .toEqual([
      {
        command: "open_activation",
        args: { url: "https://public.example:8443/activate?code=ABCDEF12" },
      },
      {
        command: "open_activation",
        args: { url: "https://public.example:8443/activate?code=ABCDEF12" },
      },
    ]);
  expect(page.url()).toBe(`${baseURL}/`);
  await expect(page.getByText("ABCDEF12", { exact: true })).toBeVisible();
});
