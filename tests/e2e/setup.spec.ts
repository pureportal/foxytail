import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import path from "node:path";
import pg from "pg";
import { test, expect, openScreen, signOut } from "./fixtures";

for (const passwordMinLength of [undefined, 14]) {
  test(`a fresh installation creates its first account with a ${passwordMinLength ?? 6}-character password and then shows sign-in`, async ({
    page,
  }) => {
    const portReservation = createServer();
    portReservation.listen(0, "127.0.0.1");
    await once(portReservation, "listening");
    const address = portReservation.address();
    if (!address || typeof address === "string") throw new Error("No setup test port");
    const origin = `http://127.0.0.1:${address.port}`;
    await new Promise<void>((resolve, reject) =>
      portReservation.close((error) => (error ? reject(error) : resolve())),
    );
    const schema = `e2e_setup_${randomBytes(8).toString("hex")}`;
    const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
    const server = spawn(
      path.join(data, process.platform === "win32" ? "media-server.exe" : "media-server"),
      ["serve"],
      {
        env: {
          ...process.env,
          MEDIA_DB_SCHEMA: schema,
          MEDIA_DATA_ROOT: data,
          MEDIA_WEB_ROOT: path.join(data, "web"),
          MEDIA_LISTEN: `127.0.0.1:${address.port}`,
          MEDIA_PUBLIC_BASE_URL: origin,
          MEDIA_ALLOW_LOCAL_HTTP: "true",
          MEDIA_AUTO_MIGRATE: "true",
          MEDIA_PASSWORD_MIN_LENGTH: passwordMinLength?.toString(),
        },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let serverError = "";
    server.stdout.resume();
    server.on("error", (error) => {
      serverError = error.message;
    });
    server.stderr.on("data", (data: Buffer) => {
      serverError += data.toString();
    });
    const database = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    let release = () => {};
    try {
      await database.connect();
      await expect
        .poll(
          async () => {
            if (server.exitCode !== null) throw new Error(serverError || "Setup server exited");
            return fetch(`${origin}/health/ready`)
              .then((response) => response.status)
              .catch(() => 0);
          },
          { timeout: 30000 },
        )
        .toBe(200);
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto(origin);
      await expect(
        page.getByRole("heading", { name: "Create administrator account" }),
      ).toBeVisible();
      await page.screenshot({ path: test.info().outputPath("first-account-desktop.png") });
      await page.setViewportSize({ width: 390, height: 844 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
      ).toBe(true);
      await page.screenshot({ path: test.info().outputPath("first-account-mobile.png") });
      const username = page.getByLabel("Username", { exact: true });
      const password = page.getByLabel("Password", { exact: true });
      const submit = page.getByRole("button", { name: "Create account", exact: true });
      await expect(password).toHaveAttribute("minlength", String(passwordMinLength ?? 6));
      await username.fill("setup-owner");
      await password.fill("short");
      await submit.click();
      expect(await password.evaluate((input: HTMLInputElement) => input.validity.tooShort)).toBe(
        true,
      );

      const chosenPassword = "p".repeat(passwordMinLength ?? 6);
      await password.fill(chosenPassword);
      let requests = 0;
      let received!: () => void;
      const responseReady = new Promise<void>((resolve) => {
        received = resolve;
      });
      const held = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route("**/api/v1/setup", async (route) => {
        if (route.request().method() !== "POST") {
          await route.continue();
          return;
        }
        requests++;
        const response = await route.fetch();
        expect(response.status()).toBe(200);
        received();
        await held;
        await route.fulfill({ response });
      });
      await submit.click();
      await responseReady;
      await expect(submit).toBeDisabled();
      await expect(username).toBeDisabled();
      await expect(password).toBeDisabled();
      await page.locator("form").evaluate((form: HTMLFormElement) => {
        form.requestSubmit();
        form.requestSubmit();
      });
      release();
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
      expect(requests).toBe(1);
      const identity = await page.request.get(`${origin}/api/v1/auth/me`);
      expect(identity.status()).toBe(200);
      expect(await identity.json()).toMatchObject({ username: "setup-owner", admin: true });
      const counts = await database.query(
        `SELECT (SELECT count(*)::int FROM ${schema}.accounts) accounts,(SELECT count(*)::int FROM ${schema}.profiles) profiles`,
      );
      expect(counts.rows[0]).toEqual({ accounts: 1, profiles: 1 });
      await page.reload();
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
      await openScreen(page, "Settings");
      const accounts = page.locator("section").filter({
        has: page.getByRole("heading", { name: "Accounts", exact: true }),
      });
      await accounts.getByRole("button", { name: "Create account", exact: true }).click();
      const accountForm = page.getByRole("form", { name: "Create account", exact: true });
      await expect(accountForm.getByLabel("Password", { exact: true })).toHaveAttribute(
        "minlength",
        String(passwordMinLength ?? 6),
      );
      await accountForm.getByLabel("Username", { exact: true }).fill("setup-viewer");
      await accountForm.getByLabel("Password", { exact: true }).fill(chosenPassword);
      const accountCreated = page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/accounts") && response.request().method() === "POST",
      );
      await accountForm.getByRole("button", { name: "Create account", exact: true }).click();
      expect((await accountCreated).status()).toBe(200);
      await expect(accountForm).toHaveCount(0);
      expect(
        (await database.query(`SELECT count(*)::int FROM ${schema}.accounts`)).rows[0].count,
      ).toBe(2);
      await signOut(page);
      await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
      await page.reload();
      await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
      await username.fill("setup-owner");
      await password.fill(chosenPassword);
      await page.getByRole("button", { name: "Sign in", exact: true }).click();
      await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
    } finally {
      release();
      await page.unrouteAll({ behavior: "wait" });
      if (server.pid && server.exitCode === null) {
        const exited = once(server, "exit");
        server.kill();
        await exited;
      }
      try {
        await database.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      } finally {
        await database.end();
      }
    }
  });
}

test("setup status failure offers a retry without guessing the account state", async ({ page }) => {
  await page.route("**/api/v1/setup", (route) => route.abort(), { times: 1 });
  await page.goto("/");
  await expect(page.getByRole("alert")).toContainText("Could not reach the server");
  await expect(page.getByLabel("Password", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Retry", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
});

test("setup completed in another tab returns to sign-in", async ({ page }) => {
  let checks = 0;
  await page.route("**/api/v1/setup", (route) =>
    route.request().method() === "GET"
      ? route.fulfill({ json: { required: checks++ === 0, password_min_length: 6 } })
      : route.fulfill({ status: 409, json: { error: "setup_complete" } }),
  );
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Create administrator account" })).toBeVisible();
  await page.getByLabel("Username", { exact: true }).fill("owner");
  await page.getByLabel("Password", { exact: true }).fill("test-setup-password");
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Sign in", exact: true })).toBeVisible();
  await expect(page.getByRole("alert")).toHaveText(
    "An account already exists. Sign in to continue.",
  );
  await expect(page.getByRole("button", { name: "Sign in", exact: true })).toBeEnabled();
});
