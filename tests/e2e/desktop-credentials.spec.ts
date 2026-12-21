import { test, expect } from "./fixtures";

test("desktop forgetting targets one server address and retains it after a storage failure", async ({
  page,
}) => {
  const serverId = "00000000-0000-4000-8000-000000000002";
  const first = "https://media.example";
  const second = "https://vpn.example";
  const calls: { serverId: string; origin: string }[] = [];
  await page.exposeFunction(
    "testNativeInvoke",
    async (command: string, args: { serverId: string; origin: string }) => {
      if (command !== "forget_credential") return null;
      calls.push(args);
      if (calls.length === 1) throw new Error("Credential could not be removed");
      return null;
    },
  );
  await page.addInitScript(
    ({ serverId, first, second }) => {
      const bridge = window as unknown as {
        testNativeInvoke: (command: string, args: unknown) => Promise<unknown>;
      };
      Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativeInvoke } });
      localStorage.setItem(
        "foxytail.servers",
        JSON.stringify([
          { server_id: serverId, origin: first, name: "Home" },
          { server_id: serverId, origin: second, name: "VPN" },
        ]),
      );
    },
    { serverId, first, second },
  );
  await page.goto("/");
  const saved = page.getByRole("list", { name: "Saved servers" });
  await expect(saved.getByRole("listitem")).toHaveCount(2);
  const forgetFirst = page.getByRole("button", { name: `Forget Home at ${first}`, exact: true });
  await forgetFirst.click();
  await expect(page.getByRole("alert")).toHaveText("Credential could not be removed");
  await expect(saved.getByRole("listitem")).toHaveCount(2);
  expect(calls).toEqual([{ serverId, origin: first }]);
  await forgetFirst.click();
  await expect(saved.getByRole("listitem")).toHaveCount(1);
  await expect(saved).toContainText(new URL(second).host);
  expect(calls).toEqual([
    { serverId, origin: first },
    { serverId, origin: first },
  ]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("foxytail.servers")!))).toEqual([
    { server_id: serverId, origin: second, name: "VPN" },
  ]);
  await page.getByRole("button", { name: `Forget VPN at ${second}`, exact: true }).click();
  await expect(saved).toHaveCount(0);
  expect(calls.at(-1)).toEqual({ serverId, origin: second });
});

test("desktop serializes address removal before another chooser action", async ({ page }) => {
  const serverId = "00000000-0000-4000-8000-000000000005";
  const calls: { serverId: string; origin: string }[] = [];
  let release!: () => void;
  let received!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const started = new Promise<void>((resolve) => {
    received = resolve;
  });
  await page.exposeFunction(
    "testNativeInvoke",
    async (command: string, args: { serverId: string; origin: string }) => {
      if (command !== "forget_credential") return null;
      calls.push(args);
      if (calls.length === 1) {
        received();
        await held;
      }
      return null;
    },
  );
  await page.addInitScript(
    ({ serverId }) => {
      const bridge = window as unknown as { testNativeInvoke: () => Promise<unknown> };
      Object.assign(window, { __TAURI_INTERNALS__: { invoke: bridge.testNativeInvoke } });
      localStorage.setItem(
        "foxytail.servers",
        JSON.stringify([
          { server_id: serverId, origin: "https://home.example", name: "Home" },
          { server_id: serverId, origin: "https://vpn.example", name: "VPN" },
        ]),
      );
    },
    { serverId },
  );
  await page.goto("/");
  const saved = page.getByRole("list", { name: "Saved servers" });
  try {
    await page
      .getByRole("button", { name: "Forget Home at https://home.example", exact: true })
      .click();
    await started;
    await expect(saved).toHaveAttribute("aria-busy", "true");
    await expect(
      page.getByRole("button", { name: "Forget VPN at https://vpn.example", exact: true }),
    ).toBeDisabled();
    await expect(page.getByRole("button", { name: "Connect", exact: true })).toBeDisabled();
    await expect(page.getByLabel("Server address")).toBeDisabled();
    expect(calls).toEqual([{ serverId, origin: "https://home.example" }]);
  } finally {
    release();
  }
  await expect(saved.getByRole("listitem")).toHaveCount(1);
  await expect(saved).toHaveAttribute("aria-busy", "false");
  await page
    .getByRole("button", { name: "Forget VPN at https://vpn.example", exact: true })
    .click();
  await expect(saved).toHaveCount(0);
  expect(calls).toEqual([
    { serverId, origin: "https://home.example" },
    { serverId, origin: "https://vpn.example" },
  ]);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("foxytail.servers")!))).toEqual(
    [],
  );
});
