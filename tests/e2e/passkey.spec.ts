import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:net";
import path from "node:path";
import pg from "pg";
import { test, expect, signOut } from "./fixtures";

async function freePort() {
  const reservation = createServer();
  reservation.listen(0, "127.0.0.1");
  await once(reservation, "listening");
  const address = reservation.address();
  if (!address || typeof address === "string") throw new Error("No passkey test port");
  await new Promise<void>((resolve, reject) =>
    reservation.close((error) => (error ? reject(error) : resolve())),
  );
  return address.port;
}

test("the first owner registers a passkey and signs in with it", async ({ page }) => {
  const port = await freePort();
  const origin = `http://localhost:${port}`;
  const schema = `e2e_passkey_${randomBytes(8).toString("hex")}`;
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
        MEDIA_LISTEN: `127.0.0.1:${port}`,
        MEDIA_PUBLIC_BASE_URL: origin,
        MEDIA_ALLOW_LOCAL_HTTP: "true",
        MEDIA_AUTO_MIGRATE: "true",
        MEDIA_PASSWORD_BREACH_CHECK: "false",
        PUREPORTAL_ACCOUNT_URL: "http://127.0.0.1:9",
      },
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  const setupLink = () => output.match(/https?:\/\/[^\s"]+#token=[\w-]+/)?.[0];
  server.stdout.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });
  server.stderr.on("data", (chunk: Buffer) => {
    output += chunk.toString();
  });
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
  });
  try {
    await database.connect();
    await expect
      .poll(
        async () => {
          if (server.exitCode !== null) throw new Error(output || "Passkey server exited");
          return setupLink() ?? "";
        },
        { timeout: 30000 },
      )
      .not.toBe("");

    const cdp = await page.context().newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    const { authenticatorId } = await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: {
        protocol: "ctap2",
        transport: "internal",
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    });

    await page.addInitScript(() => {
      PublicKeyCredential.isConditionalMediationAvailable = async () => false;
    });
    await page.goto(setupLink()!);
    await page.getByLabel("Email address", { exact: true }).fill("owner@example.test");
    await page.getByLabel("Password", { exact: true }).fill(randomBytes(16).toString("hex"));
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.getByLabel("Only me and my household", { exact: true }).check();
    await page.getByRole("button", { name: "Finish setup", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();

    await page.goto(`${origin}/settings/account`);
    const passkeys = page.getByRole("group", { name: "Passkeys", exact: true });
    await passkeys.getByRole("button", { name: "Create passkey", exact: true }).click();
    await expect(passkeys.getByRole("group", { name: "Passkey", exact: true })).toBeVisible();
    const { credentials } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
    expect(credentials).toHaveLength(1);
    expect(credentials[0].rpId).toBe("localhost");

    await signOut(page);
    await expect(
      page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Sign in with passkey", exact: true }).click();
    await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
    const me = await page.request.get(`${origin}/api/v1/me`);
    expect(me.status()).toBe(200);
    expect(await me.json()).toMatchObject({ admin: true });
    const { credentials: used } = await cdp.send("WebAuthn.getCredentials", { authenticatorId });
    expect(used[0].signCount).toBeGreaterThan(credentials[0].signCount);
  } finally {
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
