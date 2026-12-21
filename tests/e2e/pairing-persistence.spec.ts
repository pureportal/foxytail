import { test, expect, type Page, enterCredentials } from "./fixtures";
import type { APIRequestContext } from "@playwright/test";
import type { Identity } from "../../packages/contracts/src/index";
import { deviceCodeGrant } from "@foxytail/sdk";
import { renderer } from "./support/device-renderer";

async function actor(page: Page) {
  await page.goto("/");
  await enterCredentials(page);
  const signedIn = page.waitForResponse(
    (response) =>
      response.url().endsWith("/auth/password/sign-in") && response.request().method() === "POST",
  );
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  expect((await signedIn).status()).toBe(200);
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  return (await (await page.request.get("/api/v1/me")).json()) as Identity;
}

async function devices(request: APIRequestContext) {
  const response = await request.get("/api/v1/devices?limit=100");
  expect(response.ok()).toBeTruthy();
  return ((await response.json()) as { items: { id: string; name: string; revoked: boolean }[] })
    .items;
}

test("desktop retries secure storage after a real single-use device approval", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const host = await actor(page);
  const before = new Set((await devices(page.request)).map((device) => device.id));
  const tokens: string[] = [];
  let attempted!: () => void;
  const saving = new Promise<void>((resolve) => {
    attempted = resolve;
  });
  const connection = await renderer(browser, playwright, baseURL!, page, async (token) => {
    tokens.push(token);
    attempted();
    if (tokens.length === 1) {
      const nativeFailure: unknown = "Credential could not be stored";
      throw nativeFailure;
    }
  });
  try {
    const approved = await page.request.post("/api/v1/device-pairings/approve", {
      headers: { "X-CSRF-Token": host.csrf },
      data: { userCode: connection.challenge().userCode },
    });
    expect(approved.ok()).toBeTruthy();
    await saving;
    await expect(connection.client.getByRole("alert")).toHaveText("Credential could not be stored");
    await expect(
      connection.client.getByRole("button", { name: "Retry connection", exact: true }),
    ).toBeVisible();
    await expect(
      connection.client.getByText(connection.challenge().userCode, { exact: true }),
    ).toHaveCount(0);
    const redeemed = await connection.proxy.post(`${baseURL}/oauth/token`, {
      form: {
        grant_type: deviceCodeGrant,
        client_id: "foxytail-windows",
        device_code: connection.challenge().deviceCode,
      },
    });
    expect(redeemed.status()).toBe(400);
    expect((await redeemed.json()).error).toBe("invalid_grant");
    await connection.client.getByRole("button", { name: "Retry connection", exact: true }).click();
    await expect(
      connection.client.getByRole("heading", { name: "Home", exact: true }),
    ).toBeVisible();
    expect(connection.polls()).toBe(1);
    expect(tokens.length).toBe(2);
    expect(tokens.every((token) => token === tokens[0])).toBeTruthy();
    expect(connection.identity().admin).toBe(true);
    expect(connection.identity().unlocked).toBe(false);
    const created = (await devices(page.request)).filter((device) => !before.has(device.id));
    expect(created).toHaveLength(1);
    expect(created[0]!.id).toBe(connection.identity().sessionId);
    expect(created[0]!.name).toBe("Windows");
  } finally {
    await connection.close();
  }
});

test("desktop freezes an open chooser until its approved credential write completes", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const host = await actor(page);
  let release!: () => void;
  let started!: () => void;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  const writing = new Promise<void>((resolve) => {
    started = resolve;
  });
  const connection = await renderer(browser, playwright, baseURL!, page, async () => {
    started();
    await held;
  });
  try {
    await connection.client.getByRole("button", { name: "Change server", exact: true }).click();
    const approved = await page.request.post("/api/v1/device-pairings/approve", {
      headers: { "X-CSRF-Token": host.csrf },
      data: { userCode: connection.challenge().userCode },
    });
    expect(approved.ok()).toBeTruthy();
    await writing;
    await expect(connection.client.getByLabel("Server address")).toBeDisabled();
    await expect(
      connection.client.getByRole("button", { name: "Connecting…", exact: true }),
    ).toBeDisabled();
    await expect(connection.client.getByRole("button", { name: /^Forget / })).toBeDisabled();
    await expect(connection.client.getByRole("button", { name: /^Rename / })).toBeDisabled();
    await expect(
      connection.client.getByRole("button", { name: "Cancel", exact: true }),
    ).toBeDisabled();
    expect(connection.writes).toHaveLength(1);
    release();
    await expect(
      connection.client.getByRole("button", { name: "Cancel", exact: true }),
    ).toBeEnabled();
    await connection.client.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(
      connection.client.getByRole("heading", { name: "Home", exact: true }),
    ).toBeVisible();
    expect(connection.polls()).toBe(1);
    expect(connection.writes).toHaveLength(1);
  } finally {
    release();
    await connection.close();
  }
});

test("forgetting during network validation prevents a late credential write", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const host = await actor(page);
  const before = new Set((await devices(page.request)).map((device) => device.id));
  let releaseNetwork!: () => void;
  let networkStarted!: () => void;
  let releaseRemoval!: () => void;
  let removalStarted!: () => void;
  const network = new Promise<void>((resolve) => {
    releaseNetwork = resolve;
  });
  const validating = new Promise<void>((resolve) => {
    networkStarted = resolve;
  });
  const removal = new Promise<void>((resolve) => {
    releaseRemoval = resolve;
  });
  const removing = new Promise<void>((resolve) => {
    removalStarted = resolve;
  });
  let writes = 0;
  const connection = await renderer(
    browser,
    playwright,
    baseURL!,
    page,
    async () => {
      writes++;
    },
    {
      beforeMe: async () => {
        networkStarted();
        await network;
      },
      remove: async () => {
        removalStarted();
        await removal;
      },
    },
  );
  try {
    const approved = await page.request.post("/api/v1/device-pairings/approve", {
      headers: { "X-CSRF-Token": host.csrf },
      data: { userCode: connection.challenge().userCode },
    });
    expect(approved.ok()).toBeTruthy();
    await validating;
    const issued = (await devices(page.request)).filter((device) => !before.has(device.id));
    expect(issued).toHaveLength(1);
    await expect(
      connection.client.getByRole("button", { name: "Change server", exact: true }),
    ).toBeEnabled();
    await connection.client.getByRole("button", { name: "Change server", exact: true }).click();
    await expect(connection.client.getByLabel("Server address")).toBeEnabled();
    await connection.client.getByRole("button", { name: /^Forget / }).click();
    await removing;
    const rejected = connection.client.waitForResponse(
      (response) => response.url().endsWith("/api/v1/me") && response.status() === 401,
    );
    releaseNetwork();
    await rejected;
    releaseRemoval();
    await expect(connection.client.getByRole("list", { name: "Saved servers" })).toHaveCount(0);
    await expect(connection.client.getByLabel("Server address")).toBeEnabled();
    expect(writes).toBe(0);
    expect(connection.polls()).toBe(1);
    const retired = (await devices(page.request)).find((device) => device.id === issued[0]!.id);
    expect(retired).toBeUndefined();
  } finally {
    releaseNetwork();
    releaseRemoval();
    await connection.close();
  }
});

test("desktop retries an offline cancellation and makes its pending public code unusable", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const host = await actor(page);
  const before = new Set((await devices(page.request)).map((device) => device.id));
  const connection = await renderer(browser, playwright, baseURL!, page, async () => {
    throw new Error("Cancelled credential was stored");
  });
  let calls = 0;
  await connection.client.route(
    "https://pairing.example/api/v1/device-pairings/cancel",
    async (route) => {
      if (++calls === 1) return route.abort("internetdisconnected");
      return route.fallback();
    },
  );
  try {
    await connection.client.getByRole("button", { name: "Cancel pairing", exact: true }).click();
    await expect(
      connection.client.getByRole("button", { name: "Retry cancellation", exact: true }),
    ).toBeVisible();
    await expect(
      connection.client.getByText(connection.challenge().userCode, { exact: true }),
    ).toHaveCount(0);
    await connection.client
      .getByRole("button", { name: "Retry cancellation", exact: true })
      .click();
    await expect(
      connection.client.getByRole("heading", { name: "Connect to server", exact: true }),
    ).toBeVisible();
    expect(calls).toBe(2);
    const approve = await page.request.post("/api/v1/device-pairings/approve", {
      headers: { "X-CSRF-Token": host.csrf },
      data: { userCode: connection.challenge().userCode },
    });
    expect(approve.status()).toBe(404);
    const poll = await connection.proxy.post(`${baseURL}/oauth/token`, {
      form: {
        grant_type: deviceCodeGrant,
        client_id: "foxytail-windows",
        device_code: connection.challenge().deviceCode,
      },
    });
    expect(await poll.json()).toEqual({ error: "access_denied" });
    expect((await devices(page.request)).filter((device) => !before.has(device.id))).toHaveLength(
      0,
    );
    expect(connection.writes).toHaveLength(0);
  } finally {
    await connection.close();
  }
});

test("cancelling after a failed credential write revokes the already issued session", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const host = await actor(page);
  let receivedToken = "";
  let attempted!: () => void;
  const saving = new Promise<void>((resolve) => {
    attempted = resolve;
  });
  const connection = await renderer(browser, playwright, baseURL!, page, async (token) => {
    receivedToken = token;
    attempted();
    throw new Error("Credential could not be stored");
  });
  try {
    const approved = await page.request.post("/api/v1/device-pairings/approve", {
      headers: { "X-CSRF-Token": host.csrf },
      data: { userCode: connection.challenge().userCode },
    });
    expect(approved.ok()).toBeTruthy();
    await saving;
    await expect(
      connection.client.getByRole("button", { name: "Retry connection", exact: true }),
    ).toBeVisible();
    await connection.client.getByRole("button", { name: "Cancel pairing", exact: true }).click();
    await expect(
      connection.client.getByRole("heading", { name: "Connect to server", exact: true }),
    ).toBeVisible();
    const retired = (await devices(page.request)).find(
      (device) => device.id === connection.identity().sessionId,
    );
    expect(retired).toBeUndefined();
    const rejected = await connection.proxy.get(`${baseURL}/api/v1/me`, {
      headers: { Authorization: `Bearer ${receivedToken}` },
    });
    expect(rejected.status()).toBe(401);
    expect(connection.polls()).toBe(1);
    expect(connection.writes).toHaveLength(1);
  } finally {
    await connection.close();
  }
});

test("desktop reconnects to the last server on launch until signing out", async ({
  page,
  browser,
  playwright,
  baseURL,
}) => {
  const host = await actor(page);
  const connection = await renderer(browser, playwright, baseURL!, page, async () => {});
  const client = connection.client;
  const navigation = client.getByRole("navigation", { name: "Main", exact: true });
  const chooser = client.getByRole("heading", { name: "Connect to server", exact: true });
  try {
    const approved = await page.request.post("/api/v1/device-pairings/approve", {
      headers: { "X-CSRF-Token": host.csrf },
      data: { userCode: connection.challenge().userCode },
    });
    expect(approved.ok()).toBeTruthy();
    await expect(navigation).toBeVisible();
    await client.reload();
    await expect(navigation).toBeVisible();
    await expect(chooser).toHaveCount(0);
    expect(connection.polls()).toBe(1);
    await client.getByRole("button", { name: "Search titles and pages", exact: true }).click();
    await client.getByRole("option", { name: "Sign out", exact: true }).click();
    await expect(chooser).toBeVisible();
    expect(connection.stored()).toBeNull();
    await client.reload();
    await expect(chooser).toBeVisible();
    await expect(client.getByRole("list", { name: "Saved servers" })).toContainText(
      new URL(connection.origin).host,
    );
    await expect(navigation).toHaveCount(0);
  } finally {
    await connection.close();
  }
});
