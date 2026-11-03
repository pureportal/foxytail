import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import { once } from "node:events";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";
import { chromium, expect } from "@playwright/test";

assert.equal(process.platform, "win32", "Run the packaged Windows checks on Windows");
const elevation = await promisify(execFile)(
  "powershell.exe",
  [
    "-NoProfile",
    "-Command",
    "[Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
  ],
  { windowsHide: true },
);
assert.equal(
  elevation.stdout.trim(),
  "False",
  "Run the packaged Windows checks without administrator privileges",
);
const executable = path.resolve("apps/windows/src-tauri/target/release/foxytail-windows.exe");
const executableHash = createHash("sha256")
  .update(await readFile(executable))
  .digest("hex");
const directory = path.resolve("test-results", "windows-packaged", randomUUID());
await mkdir(directory, { recursive: true });
console.log(`Windows verification artifacts: ${directory}`);
const listener = net.createServer();
listener.listen(0, "127.0.0.1");
await once(listener, "listening");
const port = listener.address().port;
await new Promise((resolve, reject) =>
  listener.close((error) => (error ? reject(error) : resolve())),
);
const output = createWriteStream(path.join(directory, "application.log"));
const application = spawn(executable, [], {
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
const serverId = randomUUID();
const origin = "https://127.0.0.1:43999";
const credential = JSON.stringify({
  server_id: serverId,
  session_id: randomUUID(),
  access_token: randomBytes(32).toString("hex"),
  refresh_token: randomBytes(32).toString("hex"),
  access_expires_at: new Date(Date.now() + 900000).toISOString(),
  refresh_expires_at: new Date(Date.now() + 30 * 86400000).toISOString(),
  server_time: new Date().toISOString(),
});
const results = [];
let browser;
let page;
let credentialMayExist = false;
let failure;
const failures = [];
let evidence;
try {
  await once(application, "spawn");
  await expect
    .poll(
      async () => {
        assert.equal(application.exitCode, null, "The Windows application exited before readiness");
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
  await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
  assert.equal(new URL(page.url()).hostname, "tauri.localhost");
  assert(await page.evaluate(() => "__TAURI_INTERNALS__" in window));
  results.push("packaged WebView2 startup and local assets");
  await page.getByLabel("Server address").fill("ftp://example.invalid");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Enter an HTTPS server URL");
  await expect(page.getByLabel("Server address")).toBeEnabled();
  results.push("unsupported server-address rejection and recovery");
  await page.getByLabel("Server address").fill("");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await page.screenshot({ path: path.join(directory, "server-chooser.png") });
  const invoke = (command, args) =>
    page.evaluate(({ command, args }) => window.__TAURI_INTERNALS__.invoke(command, args), {
      command,
      args,
    });
  credentialMayExist = true;
  await assert.rejects(
    invoke("save_credential", { serverId, origin: "http://127.0.0.1:43999", token: credential }),
    /Invalid server origin/,
  );
  assert.equal(await invoke("read_credential", { serverId, origin }), null);
  credentialMayExist = false;
  results.push("native credential rejection before storage");
  credentialMayExist = true;
  await invoke("save_credential", { serverId, origin, token: credential });
  assert((await invoke("read_credential", { serverId, origin })) === credential);
  assert.equal(
    await invoke("read_credential", { serverId, origin: "https://127.0.0.1:43998" }),
    null,
  );
  results.push("actual Windows Credential Manager round trip and origin binding");
  const replacement = JSON.stringify({
    ...JSON.parse(credential),
    access_token: randomBytes(32).toString("hex"),
    refresh_token: randomBytes(32).toString("hex"),
  });
  assert.equal(
    await invoke("replace_credential", {
      serverId,
      origin,
      expected: credential,
      token: replacement,
    }),
    true,
  );
  assert.equal(
    await invoke("replace_credential", {
      serverId,
      origin,
      expected: credential,
      token: credential,
    }),
    false,
  );
  assert.equal(await invoke("read_credential", { serverId, origin }), replacement);
  results.push("actual Windows Credential Manager rotation rejects a stale expected value");
  await invoke("forget_credential", { serverId, origin });
  credentialMayExist = false;
  assert.equal(await invoke("read_credential", { serverId, origin }), null);
  results.push("actual Windows Credential Manager removal");
  assert.equal(
    await invoke("replace_credential", {
      serverId,
      origin,
      expected: replacement,
      token: credential,
    }),
    false,
  );
  assert.equal(await invoke("read_credential", { serverId, origin }), null);
  results.push("native rotation cannot recreate a removed credential");
  const cdp = await context.newCDPSession(page);
  const before = page.url();
  const navigation = await cdp.send("Page.navigate", { url: "https://example.invalid/" });
  assert.equal(navigation.errorText, "net::ERR_ABORTED");
  assert.equal(page.url(), before);
  await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
  results.push("native external top-level navigation denial");
  assert.equal(
    createHash("sha256")
      .update(await readFile(executable))
      .digest("hex"),
    executableHash,
  );
  evidence = {
    recordedAt: new Date().toISOString(),
    executable,
    executableSha256: executableHash,
    browserVersion: browser.version(),
    isolatedProfile: true,
    certificateVerificationUnchanged: true,
    results,
    qualifiesInstallerInstallation: false,
    qualifiesPlaybackOrHardware: false,
    qualifiesAuthenticatedWorkflows: false,
  };
} catch (error) {
  failure = error;
  failures.push(error);
} finally {
  if (failure && page && !page.isClosed()) {
    try {
      await page.screenshot({ path: path.join(directory, "failure.png") });
    } catch (error) {
      failures.push(error);
    }
  }
  for (const cleanup of [
    async () => {
      if (credentialMayExist && page) {
        await page.evaluate(
          ({ serverId, origin }) =>
            window.__TAURI_INTERNALS__.invoke("forget_credential", { serverId, origin }),
          { serverId, origin },
        );
      }
    },
    async () => {
      if (browser) await browser.close();
    },
    async () => {
      if (application.exitCode === null && typeof application.pid === "number") {
        await promisify(execFile)("taskkill.exe", ["/PID", String(application.pid), "/T", "/F"], {
          windowsHide: true,
        }).catch((error) => {
          if (application.exitCode === null) throw error;
        });
      }
    },
    async () => {
      await new Promise((resolve) => output.end(resolve));
    },
  ]) {
    try {
      await cleanup();
    } catch (error) {
      failures.push(error);
    }
  }
}
if (failures.length) throw new AggregateError(failures, "Packaged Windows verification failed");
await writeFile(
  path.join(directory, "verification.json"),
  JSON.stringify(evidence, null, 2) + "\n",
);
console.log(`Packaged Windows startup and credential checks passed: ${results.length} checks.`);
