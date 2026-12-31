import { test, expect } from "./fixtures";

test("web sign-in and the server chooser show the local address", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
  await expect(page.getByLabel("Server address")).toHaveValue(/^http:\/\/127\.0\.0\.1:\d+$/);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
});

test("local connections and saved connections use the web proxy", async ({ page, baseURL }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  const address = await page.getByLabel("Server address").inputValue();
  const discovery = page.waitForRequest("**/.well-known/media-platform");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  expect(new URL((await discovery).url()).origin).toBe(new URL(baseURL!).origin);
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  const saved = page.getByRole("list", { name: "Saved servers" });
  await expect(saved).toContainText(new URL(address).host);
  const reconnect = page.waitForRequest("**/.well-known/media-platform");
  await saved.getByRole("button").first().click();
  expect(new URL((await reconnect).url()).origin).toBe(new URL(baseURL!).origin);
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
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
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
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
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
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
    await expect(
      page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
    ).toBeVisible();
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

test("desktop sign-in keeps failures visible and permits a retry", async ({ page, baseURL }) => {
  await page.addInitScript(() => {
    Object.assign(window, {
      __TAURI_INTERNALS__: {
        invoke: (command: string) =>
          command === "authorize_in_browser" ? new Promise(() => undefined) : Promise.resolve(null),
      },
    });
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
  await page.route("https://media.example/.well-known/media-platform", (route) => route.abort(), {
    times: 1,
  });
  await field.fill("https://media.example");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Could not reach the server. Check the address and that the server is running.",
  );
  await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
  await page.route("https://media.example/.well-known/media-platform", (route) =>
    route.fulfill({
      json: { server_id: serverId, display_name: "Home", api_version: "1" },
      headers,
    }),
  );
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(
    page.getByRole("status", { name: "Waiting for your browser", exact: true }),
  ).toBeVisible();
});

for (const outcome of ["denied", "expired"] as const) {
  test(`desktop ${outcome} invitation pairing returns to a recoverable connection form`, async ({
    page,
    baseURL,
  }) => {
    const calls: string[] = [];
    await page.exposeFunction("testNativePairing", async (command: string) => {
      if (!/^(plugin:window\||offline_|windows_updates_available$)/.test(command))
        calls.push(command);
      return null;
    });
    await page.addInitScript(() => {
      const bridge = window as unknown as { testNativePairing: () => Promise<unknown> };
      Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativePairing } });
    });
    const serverId = "00000000-0000-4000-8000-000000000005";
    const invitation = `https://pair.example/pair#server_id=${serverId}&invitation=${"e".repeat(64)}`;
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
    let claims = 0;
    await page.route("https://pair.example/api/v1/device-invitations/claim", (route) => {
      claims++;
      return route.fulfill({
        headers,
        json: {
          serverId,
          deviceCode: "c".repeat(64),
          userCode: claims === 1 ? "BCDF-GHJK" : "BCDF-GHJL",
          verificationUri: "https://pair.example/activate",
          verificationUriComplete: "https://pair.example/activate?code=BCDF-GHJK",
          interval: 1,
          expiresIn: 300,
        },
      });
    });
    let polls = 0;
    await page.route("https://pair.example/oauth/token", (route) => {
      polls++;
      return route.fulfill({
        headers,
        status: 400,
        json: { error: outcome === "denied" ? "access_denied" : "expired_token" },
      });
    });
    await page.goto("/");
    await page.getByLabel("Server address").fill(invitation);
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
    await page.getByLabel("Server address").fill(invitation);
    await page.getByRole("button", { name: "Connect", exact: true }).click();
    await expect(page.getByText("BCDF-GHJL", { exact: true })).toBeVisible();
    expect(claims).toBe(2);
    expect(calls).toEqual([]);
  });
}
