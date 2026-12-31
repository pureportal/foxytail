import { test, expect } from "./fixtures";

const server = {
  origin: "https://offline.example",
  server_id: "00000000-0000-4000-8000-000000000001",
  name: "Home",
};

for (const desktop of [false, true]) {
  test(`${desktop ? "desktop" : "web"} renames an offline saved address and preserves its credentials`, async ({
    page,
  }) => {
    const nativeCalls: string[] = [];
    const requests: string[] = [];
    await page.exposeFunction("testNativeInvoke", async (command: string) => {
      if (!command.startsWith("plugin:window|") && !command.startsWith("offline_"))
        nativeCalls.push(command);
      return null;
    });
    await page.addInitScript(
      ({ server, desktop }) => {
        if (desktop) {
          const bridge = window as unknown as { testNativeInvoke: () => Promise<unknown> };
          Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativeInvoke } });
        }
        if (!localStorage.getItem("foxytail.servers"))
          localStorage.setItem(
            "foxytail.servers",
            JSON.stringify([
              server,
              { ...server, origin: "https://lan.example:8443" },
              {
                ...server,
                origin: "https://other.example",
                server_id: "00000000-0000-4000-8000-000000000002",
              },
            ]),
          );
      },
      { server, desktop },
    );
    page.on("request", (request) => {
      if (
        ["offline.example", "lan.example", "other.example"].includes(
          new URL(request.url()).hostname,
        )
      )
        requests.push(request.url());
    });
    await page.goto("/");
    if (!desktop) await page.getByRole("button", { name: "Change server", exact: true }).click();
    await page
      .getByRole("button", { name: "Rename Home at https://offline.example", exact: true })
      .click();
    const name = page.getByLabel("Server name", { exact: true });
    await name.fill("Uncommitted");
    await page.getByRole("button", { name: "Cancel rename", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Home offline.example", exact: true }),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Rename Home at https://offline.example", exact: true })
      .click();
    await name.fill(" ");
    await page.getByRole("button", { name: "Save name", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Enter a server name of 1–200 characters without control characters.",
    );
    await name.fill("  Living room 🦊  ");
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        Storage.prototype.setItem = write;
        if (key === "foxytail.servers") throw new DOMException("Storage denied", "SecurityError");
        write.call(this, key, value);
      };
    });
    await page.getByRole("button", { name: "Save name", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Server name could not be saved. Allow local storage and try again.",
    );
    await page.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        Storage.prototype.setItem = write;
        if (key === "foxytail.servers")
          throw new DOMException("Storage denied", "QuotaExceededError");
        write.call(this, key, value);
      };
    });
    await page.getByRole("button", { name: "Save name", exact: true }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Server name could not be saved. Free some browser storage and try again.",
    );
    await expect(name).toHaveValue("  Living room 🦊  ");
    expect(
      await page.evaluate(() => JSON.parse(localStorage.getItem("foxytail.servers")!)[0].name),
    ).toBe("Home");
    await page.getByRole("button", { name: "Save name", exact: true }).click();
    await expect(name).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Living room 🦊 offline.example", exact: true }),
    ).toBeVisible();
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("foxytail.servers")!));
    expect(saved).toEqual([
      { ...server, name: "Living room 🦊" },
      { ...server, origin: "https://lan.example:8443" },
      {
        ...server,
        origin: "https://other.example",
        server_id: "00000000-0000-4000-8000-000000000002",
      },
    ]);
    await page.reload();
    if (!desktop) await page.getByRole("button", { name: "Change server", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Living room 🦊 offline.example", exact: true }),
    ).toBeVisible();
    expect(nativeCalls).toEqual(desktop ? ["read_credential", "read_credential"] : []);
    expect(requests).toEqual([]);
  });
}

test("reconnecting keeps a saved name when the advertised name changes", async ({
  page,
  baseURL,
}) => {
  await page.addInitScript(
    ({ server, origin }) => {
      localStorage.setItem(
        "foxytail.servers",
        JSON.stringify([{ ...server, origin, name: "My library" }]),
      );
    },
    { server, origin: new URL(baseURL!).origin },
  );
  await page.route("**/.well-known/media-platform", (route) =>
    route.fulfill({
      json: { server_id: server.server_id, display_name: "Advertised name", api_version: "1" },
    }),
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await page
    .getByRole("button", { name: `My library ${new URL(baseURL!).host}`, exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => JSON.parse(localStorage.getItem("foxytail.servers")!)[0].name),
  ).toBe("My library");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await expect(
    page.getByRole("button", { name: `My library ${new URL(baseURL!).host}`, exact: true }),
  ).toBeVisible();
});

test("saved-name editing fits phone and desktop layouts", async ({ page }, testInfo) => {
  await page.addInitScript(
    (server) => localStorage.setItem("foxytail.servers", JSON.stringify([server])),
    server,
  );
  await page.goto("/");
  await page.getByRole("button", { name: "Change server", exact: true }).click();
  await page
    .getByRole("button", { name: "Rename Home at https://offline.example", exact: true })
    .click();
  await page.getByLabel("Server name", { exact: true }).fill("Living room 🦊");
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    const entry = page.getByRole("button", { name: "Home offline.example", exact: true });
    await expect(entry.locator("strong")).toBeInViewport();
    const bounds = await entry.evaluate((button) => {
      const name = button.querySelector("strong")!;
      return {
        button: button.getBoundingClientRect().toJSON(),
        name: name.getBoundingClientRect().toJSON(),
        color: getComputedStyle(name).color,
        opacity: getComputedStyle(name).opacity,
      };
    });
    expect(bounds.name.top).toBeGreaterThanOrEqual(bounds.button.top);
    expect(bounds.name.bottom).toBeLessThanOrEqual(bounds.button.bottom);
    await testInfo.attach(`saved-name-bounds-${width}`, {
      body: JSON.stringify(bounds),
      contentType: "application/json",
    });
    await expect(page.getByRole("button", { name: "Save name", exact: true })).toBeInViewport();
    await expect(page.getByRole("button", { name: "Cancel rename", exact: true })).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    await page.screenshot({
      path: testInfo.outputPath(`server-name-${width}.png`),
      fullPage: true,
    });
  }
});
