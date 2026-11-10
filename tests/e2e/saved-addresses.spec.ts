import { test, expect } from "./fixtures";

test("web saved-address corruption stays recoverable when storage initially denies reset", async ({
  page,
}) => {
  await page.addInitScript(() => localStorage.setItem("foxytail.servers", "{}"));
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Saved server addresses could not be read. Reset them to reconnect.",
  );
  await expect(page.getByLabel("Server address")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("foxytail.servers"))).toBe("{}");
  await page.evaluate(() => {
    const remove = Storage.prototype.removeItem;
    Storage.prototype.removeItem = function (key) {
      Storage.prototype.removeItem = remove;
      if (key === "foxytail.servers")
        throw new DOMException("Storage is unavailable", "SecurityError");
      remove.call(this, key);
    };
  });
  const reset = page.getByRole("button", { name: "Reset saved addresses", exact: true });
  await reset.click();
  await expect(page.getByRole("alert")).toHaveText(
    "Saved addresses could not be reset. Allow local storage and try again.",
  );
  expect(await page.evaluate(() => localStorage.getItem("foxytail.servers"))).toBe("{}");
  await reset.click();
  await expect(page.getByLabel("Server address")).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("foxytail.servers"))).toBeNull();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
});

test("desktop rejects invalid stored origins before using native credentials", async ({ page }) => {
  const calls: string[] = [];
  await page.exposeFunction("testNativeInvoke", async (command: string) => {
    if (!command.startsWith("plugin:window|") && !command.startsWith("offline_"))
      calls.push(command);
    return null;
  });
  await page.addInitScript(() => {
    const bridge = window as unknown as { testNativeInvoke: () => Promise<unknown> };
    Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativeInvoke } });
    localStorage.setItem(
      "foxytail.servers",
      JSON.stringify([
        {
          server_id: "00000000-0000-4000-8000-000000000003",
          name: "Home",
          origin: "https://media.example/path",
        },
      ]),
    );
  });
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Reset saved addresses" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Saved servers" })).toHaveCount(0);
  expect(calls).toEqual([]);
  await page.getByRole("button", { name: "Reset saved addresses" }).click();
  await expect(page.getByLabel("Server address")).toHaveValue("");
  expect(calls).toEqual([]);
});

test("a full desktop address list retains its entries and offers a recovery action", async ({
  page,
  baseURL,
}) => {
  const serverId = "00000000-0000-4000-8000-000000000004";
  const calls: string[] = [];
  await page.exposeFunction("testNativeInvoke", async (command: string) => {
    if (!command.startsWith("plugin:window|") && !command.startsWith("offline_"))
      calls.push(command);
    return null;
  });
  await page.addInitScript(
    ({ serverId }) => {
      const bridge = window as unknown as { testNativeInvoke: () => Promise<unknown> };
      Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativeInvoke } });
      localStorage.setItem(
        "foxytail.servers",
        JSON.stringify(
          Array.from({ length: 64 }, (_, index) => ({
            server_id: serverId,
            name: `Server ${index}`,
            origin: `https://server-${index}.example`,
          })),
        ),
      );
    },
    { serverId },
  );
  const headers = {
    "access-control-allow-origin": new URL(baseURL!).origin,
    "access-control-allow-credentials": "true",
  };
  await page.route("https://new.example/.well-known/media-platform", (route) =>
    route.fulfill({
      json: { server_id: serverId, display_name: "New server", api_version: "1" },
      headers,
    }),
  );
  await page.route("https://new.example/api/v1/auth/device/start", (route) =>
    route.fulfill({
      json: {
        server_id: serverId,
        device_code: "b".repeat(64),
        user_code: "ABCDEF12",
        verification_uri: "https://new.example/activate",
        interval: 5,
        expires_at: new Date(Date.now() + 300_000).toISOString(),
      },
      headers,
    }),
  );
  await page.goto("/");
  const saved = page.getByRole("list", { name: "Saved servers" });
  await expect(saved.getByRole("listitem")).toHaveCount(64);
  await page.getByLabel("Server address").fill("https://new.example");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Forget a saved address before adding another server.",
  );
  await expect(saved.getByRole("listitem")).toHaveCount(64);
  expect(calls).toEqual(["read_credential"]);
  await page
    .getByRole("button", { name: "Forget Server 0 at https://server-0.example", exact: true })
    .click();
  await expect(saved.getByRole("listitem")).toHaveCount(63);
  expect(calls).toEqual(["read_credential", "forget_credential"]);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Pair device", exact: true })).toBeVisible();
  expect(calls).toEqual(["read_credential", "forget_credential", "read_credential"]);
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("foxytail.servers")!).length),
  ).toBe(64);
});
