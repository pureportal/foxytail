import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { chromium, expect } from "@playwright/test";
import { startAnnouncer } from "./announcer.mjs";

assert.equal(process.platform, "win32");
const execute = promisify(execFile);
const elevation = await execute(
  "powershell.exe",
  [
    "-NoProfile",
    "-Command",
    "[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
  ],
  { windowsHide: true },
);
assert.equal(elevation.stdout.trim(), "False", "Run these checks without administrator privileges");
Object.assign(process.env, {
  NATIVE_TEST_ORIGIN: "https://127.0.0.1:18516",
  NATIVE_TEST_BACKEND_PORT: "18117",
  NATIVE_TEST_CONNECTION_ONLY: "true",
  NATIVE_TEST_AUTO_APPROVE: "false",
});
const executable = path.resolve("apps/windows/src-tauri/target/release/foxytail-windows.exe");
const hash = (value) => createHash("sha256").update(value).digest("hex");
const executableHash = hash(await readFile(executable));
const { api, close, database, schema, origin, observeApiRequests } =
  await import("../native/start.mjs");
const directory = path.resolve("test-results/windows-device-credentials", schema);
await mkdir(directory, { recursive: true });
console.log(`Packaged Windows HTTPS artifacts: ${directory}`);
let application;
let browser;
let output;
let page;
let serverId;
let failure;
let debuggingPort;
let previousTarget;
let announcer;
let enrollmentRequests = 0;
const errors = [];
const results = [];
const refreshes = [];
const preflights = [];
const removeObserver = observeApiRequests("/api/v1/auth/device/refresh", (request) => {
  if (request.method === "POST") refreshes.push(request.status);
  if (request.method === "OPTIONS") preflights.push(request.status);
});
const removeEnrollmentObserver = observeApiRequests("/api/v1/auth/device/start", (request) => {
  if (request.method === "POST") enrollmentRequests++;
});
const invoke = (command, args) =>
  page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), {
    command,
    args,
  });
const readCredential = async () =>
  JSON.parse(await invoke("read_credential", { serverId, origin: origin.origin }));
async function stop() {
  if (application && application.exitCode === null) {
    const exited = once(application, "exit");
    await execute("taskkill.exe", ["/PID", String(application.pid), "/T", "/F"], {
      windowsHide: true,
    }).catch((error) => {
      if (application.exitCode === null) throw error;
    });
    await exited;
  }
  if (browser) {
    await browser.close();
    browser = null;
  }
  application = null;
  page = null;
  if (output) await new Promise((resolve) => output.end(resolve));
  output = null;
}
async function launch(phase, discover = false) {
  if (debuggingPort === undefined) {
    const listener = net.createServer();
    listener.listen(0, "127.0.0.1");
    await once(listener, "listening");
    debuggingPort = listener.address().port;
    await new Promise((resolve, reject) =>
      listener.close((error) => (error ? reject(error) : resolve())),
    );
  }
  const port = debuggingPort;
  output = createWriteStream(path.join(directory, `${phase}.log`));
  application = spawn(executable, [], {
    windowsHide: true,
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: path.join(directory, "profile"),
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-address=127.0.0.1 --remote-debugging-port=${port}`,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  application.stdout.pipe(output, { end: false });
  application.stderr.pipe(output, { end: false });
  await once(application, "spawn");
  await expect
    .poll(
      async () => {
        assert.equal(application.exitCode, null);
        try {
          return (
            await fetch(`http://127.0.0.1:${port}/json/version`, {
              signal: AbortSignal.timeout(1000),
            })
          ).ok;
        } catch {
          return false;
        }
      },
      { timeout: 30000 },
    )
    .toBe(true);
  browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`);
  const context = browser.contexts()[0];
  await expect.poll(() => context.pages().length).toBe(1);
  page = context.pages()[0];
  await expect(page.getByRole("heading", { name: "Connect to server", exact: true })).toBeVisible();
  assert.equal(new URL(page.url()).hostname, "tauri.localhost");
  const cdp = await context.newCDPSession(page);
  const { targetInfo } = await cdp.send("Target.getTargetInfo");
  assert.notEqual(targetInfo.targetId, previousTarget);
  previousTarget = targetInfo.targetId;
  await cdp.detach();
  if (discover) {
    await page.getByRole("button", { name: "Find servers", exact: true }).click();
    const discovered = page.getByRole("list", { name: "Discovered servers" });
    await expect(discovered).toBeVisible({ timeout: 20000 });
    await discovered.getByRole("button").filter({ hasText: origin.origin }).click();
    await expect(page.getByLabel("Server address", { exact: true })).toHaveValue(origin.origin);
    assert.equal(enrollmentRequests, 0);
    assert.equal(await page.evaluate(() => localStorage.getItem("foxytail.servers")), null);
    await page.screenshot({ path: path.join(directory, "discovery.png") });
    results.push(
      "real multicast discovery fills the address without starting enrollment or saving it",
    );
  } else await page.getByLabel("Server address", { exact: true }).fill(origin.origin);
  await page.getByRole("button", { name: "Connect", exact: true }).click();
}
async function verify(credential) {
  assert.equal(credential.server_id, serverId);
  const session = (
    await database.query(
      `SELECT token_hash,administration,unlocked_until,revoked FROM ${schema}.sessions WHERE id=$1`,
      [credential.session_id],
    )
  ).rows[0];
  assert.deepEqual(session, {
    token_hash: hash(credential.access_token),
    administration: false,
    unlocked_until: null,
    revoked: false,
  });
  const refresh = (
    await database.query(
      `SELECT token_hash FROM ${schema}.device_refresh_credentials WHERE session_id=$1 AND used_at IS NULL`,
      [credential.session_id],
    )
  ).rows;
  assert.deepEqual(refresh, [{ token_hash: hash(credential.refresh_token) }]);
  const saved = await page.evaluate(() => localStorage.getItem("foxytail.servers"));
  assert(!saved.includes(credential.access_token) && !saved.includes(credential.refresh_token));
}
try {
  serverId = (await api("/.well-known/media-platform")).server_id;
  announcer = await startAnnouncer(origin.origin, directory);
  await launch("enrollment", true);
  let pending;
  await expect
    .poll(async () => {
      const rows = (
        await database.query(
          `SELECT user_code FROM ${schema}.pairing WHERE device_name='Windows' AND status='pending' AND expires_at>clock_timestamp()`,
        )
      ).rows;
      assert(rows.length <= 1);
      pending = rows[0];
      return Boolean(pending);
    })
    .toBe(true);
  await api("/api/v1/auth/device/approve", "POST", {
    user_code: pending.user_code,
    administration: false,
  });
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible({
    timeout: 15000,
  });
  const original = await readCredential();
  await verify(original);
  results.push("explicit HTTPS enrollment with real Credential Manager persistence");
  await database.query(
    `UPDATE ${schema}.sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
    [original.session_id],
  );
  const refreshed = page.waitForResponse(
    (response) => response.url().endsWith("/auth/device/refresh") && response.status() === 200,
  );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await refreshed;
  await expect
    .poll(async () => (await readCredential()).access_token !== original.access_token)
    .toBe(true);
  const current = await readCredential();
  assert(current.refresh_token !== original.refresh_token);
  await verify(current);
  results.push("expired access rotates and durably replaces both credentials");
  await stop();
  await database.query(
    `UPDATE ${schema}.sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
    [original.session_id],
  );
  await launch("restoration");
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible({
    timeout: 15000,
  });
  const restored = await readCredential();
  assert.equal(restored.session_id, original.session_id);
  assert(restored.access_token !== current.access_token);
  assert(restored.refresh_token !== current.refresh_token);
  await verify(restored);
  assert.equal(
    (
      await database.query(
        `SELECT count(*)::int count FROM ${schema}.pairing WHERE device_name='Windows'`,
      )
    ).rows[0].count,
    1,
  );
  results.push("process restart renews the saved session without another enrollment");
  await assert.rejects(
    api("/api/v1/auth/device/refresh", "POST", {
      server_id: serverId,
      refresh_token: original.refresh_token,
      request_id: randomUUID(),
    }),
    /POST \/api\/v1\/auth\/device\/refresh \(401\)/,
  );
  await page.getByRole("button", { name: "Refresh", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Connect to server", exact: true })).toBeVisible();
  await expect
    .poll(() => invoke("read_credential", { serverId, origin: origin.origin }))
    .toBeNull();
  assert.equal(
    (
      await database.query(`SELECT revoked FROM ${schema}.sessions WHERE id=$1`, [
        original.session_id,
      ])
    ).rows[0].revoked,
    true,
  );
  assert.equal(
    (
      await database.query(
        `SELECT count(*)::int count FROM ${schema}.audit_events WHERE action='device_refresh_reused' AND object_id=$1`,
        [original.session_id],
      )
    ).rows[0].count,
    1,
  );
  results.push("refresh replay revokes the session and removes its protected credential");
  assert.deepEqual(refreshes, [200, 200, 401, 401]);
  assert(preflights.length > 0 && preflights.every((status) => status === 200));
  assert.equal(hash(await readFile(executable)), executableHash);
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        executableSha256: executableHash,
        results,
        refreshes,
        realPostgreSqlAndRedis: true,
        preflights,
        actualCredentialManager: true,
        standardUser: true,
        freshRendererAfterRestart: true,
        certificateVerificationUnchanged: true,
        actualMdnsDiscovery: true,
        announcerExecutableSha256: announcer.executableSha256,
        qualifiesCrossLanDiscovery: false,
        qualifiesInstallerOrPlayback: false,
        qualifiesPhysicalDevices: false,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Packaged Windows HTTPS credential checks passed: ${results.length} checks.`);
} catch (error) {
  failure = error;
  errors.push(error);
} finally {
  removeObserver();
  removeEnrollmentObserver();
  if (failure) {
    try {
      await writeFile(
        path.join(directory, "failure.json"),
        JSON.stringify(
          {
            results,
            refreshes,
            preflights,
            error: String(failure.stack ?? failure),
          },
          null,
          2,
        ) + "\n",
      );
    } catch (error) {
      errors.push(error);
    }
  }
  if (failure && page && !page.isClosed()) {
    try {
      await page.screenshot({ path: path.join(directory, "failure.png") });
    } catch (error) {
      errors.push(error);
    }
  }
  for (const cleanup of [
    async () => {
      if (page && serverId) await invoke("forget_credential", { serverId, origin: origin.origin });
    },
    stop,
    async () => {
      if (announcer) await announcer.close();
    },
    close,
  ]) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
}
if (errors.length)
  throw new AggregateError(errors, "Packaged Windows HTTPS credential verification failed");
