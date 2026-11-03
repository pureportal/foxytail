import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect } from "@playwright/test";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_REFRESH_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const execute = promisify(execFile);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const command = async (args, timeout = 30000) =>
  (
    await execute(adb, ["-s", serial, ...args], {
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
const avd = (await command(["shell", "getprop", "ro.boot.qemu.avd_name"])).trim();
assert.match(avd, /foxytail/i);
assert.equal(
  (await command(["shell", "pm", "list", "features"])).includes(
    "feature:android.software.leanback",
  ),
  flavor === "tv",
);
process.env.NATIVE_TEST_AUTO_APPROVE = "false";
process.env.NATIVE_TEST_CONNECTION_ONLY = "true";
const { api, close, database, origin, schema, observeApiRequests } = await import("./start.mjs");
const directory = path.resolve("test-results/native-device-credentials", schema);
const application = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const hashes = {};
const outcomes = [];
const refreshes = [];
let replayCredential;
let phase = "background";
let activeInstrumentation;
let failure;
let removeObserver;
const cleanupErrors = [];
async function marker(file) {
  try {
    return JSON.parse(await command(["shell", "run-as", application, "cat", `files/${file}`]));
  } catch (error) {
    if (String(error.stderr).includes("No such file")) return null;
    throw error;
  }
}
async function waitForMarker(file, finished) {
  let value;
  await expect
    .poll(
      async () => {
        if (finished()) throw new Error(`Instrumentation ended before ${file}`);
        value = await marker(file);
        return value !== null;
      },
      { timeout: 45000 },
    )
    .toBe(true);
  return value;
}
async function verify(record) {
  const rows = (
    await database.query(
      `SELECT token_hash,administration,unlocked_until FROM ${schema}.sessions WHERE id=$1 AND NOT revoked`,
      [record.sessionId],
    )
  ).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].token_hash, record.accessSha256);
  assert.equal(rows[0].administration, false);
  assert.equal(rows[0].unlocked_until, null);
  const tokens = (
    await database.query(
      `SELECT token_hash FROM ${schema}.device_refresh_credentials WHERE session_id=$1 AND used_at IS NULL`,
      [record.sessionId],
    )
  ).rows;
  assert.deepEqual(tokens, [{ token_hash: record.refreshSha256 }]);
}
try {
  await mkdir(directory, { recursive: true });
  await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  await command(["shell", "wm", "dismiss-keyguard"]);
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ]) {
    hashes[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)], 60000);
  }
  assert.equal((await command(["shell", "pm", "clear", application])).trim(), "Success");
  const descriptor = await api("/.well-known/media-platform");
  removeObserver = observeApiRequests("/api/v1/auth/device/refresh", (request) => {
    const body = JSON.parse(request.body ?? "{}");
    if (request.status === 200 && !replayCredential) replayCredential = body.refresh_token;
    refreshes.push({
      phase,
      status: request.status,
      expectedServer: body.server_id === descriptor.server_id,
    });
  });
  let session;
  for (const method of [
    "nativePlaybackApiRefreshesWhileTheInterfaceIsInTheBackground",
    "anExpiredAccessCredentialRenewsAfterProcessRestart",
    "aReplayedRefreshRequiresNewConsentAndClearsTheStoredCredential",
  ]) {
    await command(["shell", "am", "force-stop", application]);
    if (method.startsWith("anExpired")) {
      phase = "restart";
      await database.query(
        `UPDATE ${schema}.sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
        [session],
      );
    }
    if (method.startsWith("aReplayed")) {
      phase = "replay";
      assert(replayCredential);
      await assert.rejects(
        api("/api/v1/auth/device/refresh", "POST", {
          server_id: descriptor.server_id,
          refresh_token: replayCredential,
          request_id: randomUUID(),
        }),
        /POST \/api\/v1\/auth\/device\/refresh \(401\)/,
      );
      assert.equal(
        (
          await database.query(
            `SELECT count(*)::int count FROM ${schema}.audit_events WHERE action='device_refresh_reused' AND object_id=$1`,
            [session],
          )
        ).rows[0].count,
        1,
      );
      phase = "revoked-restore";
    }
    let finished = false;
    let instrumentFailure;
    const started = performance.now();
    const pending = command(
      [
        "shell",
        "am",
        "instrument",
        "-w",
        "-r",
        "-e",
        "class",
        `net.foxytail.media.DeviceRefreshTest#${method}`,
        "-e",
        "serverUrl",
        origin.origin,
        "-e",
        "serverId",
        descriptor.server_id,
        `${application}.test/androidx.test.runner.AndroidJUnitRunner`,
      ],
      120000,
    )
      .then(
        (output) => ({ output }),
        (error) => {
          instrumentFailure = error;
          return { output: error.stdout ?? "" };
        },
      )
      .finally(() => {
        finished = true;
      });
    activeInstrumentation = { method, pending };
    if (method.startsWith("nativePlayback")) {
      const review = await waitForMarker("refresh-review.json", () => finished);
      await api("/api/v1/auth/device/approve", "POST", {
        user_code: review.userCode,
        administration: false,
      });
      await command(["shell", "run-as", application, "touch", "files/refresh-approved"]);
      const ready = await waitForMarker("refresh-ready.json", () => finished);
      session = ready.sessionId;
      await verify(ready);
      await database.query(
        `UPDATE ${schema}.sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
        [session],
      );
      await command(["shell", "run-as", application, "touch", "files/refresh-expired"]);
    }
    const result = await pending;
    await writeFile(path.join(directory, `${method}.log`), result.output);
    activeInstrumentation = null;
    if (instrumentFailure) throw instrumentFailure;
    assert.match(result.output, /OK \(1 test\)/);
    if (method.startsWith("aReplayed")) {
      assert.deepEqual(await marker("refresh-revoked.json"), { credentialAbsent: true });
      const row = (
        await database.query(`SELECT revoked FROM ${schema}.sessions WHERE id=$1`, [session])
      ).rows[0];
      assert.equal(row.revoked, true);
    } else {
      const record = await marker(
        method.startsWith("nativePlayback") ? "refresh-background.json" : "refresh-restarted.json",
      );
      assert.equal(record.sessionId, session);
      await verify(record);
    }
    outcomes.push({ method, elapsedMilliseconds: performance.now() - started });
  }
  assert.deepEqual(
    refreshes.map((record) => [record.phase, record.status]),
    [
      ["background", 200],
      ["restart", 200],
      ["replay", 401],
      ["revoked-restore", 401],
    ],
  );
  assert(refreshes.every((record) => record.expectedServer));
  await writeFile(
    path.join(directory, "result.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        avd,
        flavor,
        hashes,
        outcomes,
        refreshes,
        backgroundNativeApi: true,
        keystorePersistence: true,
        certificateVerificationUnchanged: true,
        qualifiesMediaPlayback: false,
        qualifiesPhysicalDevices: false,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Native credential rotation checks passed: ${directory}`);
} catch (error) {
  failure = error;
} finally {
  removeObserver?.();
  if (failure) {
    try {
      await writeFile(
        path.join(directory, "failure.json"),
        JSON.stringify(
          {
            flavor,
            phase,
            refreshes,
            error: String(failure.stack ?? failure).replaceAll(
              replayCredential || "[no credential]",
              "[redacted]",
            ),
          },
          null,
          2,
        ) + "\n",
      );
    } catch (error) {
      cleanupErrors.push(error);
    }
    try {
      const screenshot = await execute(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
        windowsHide: true,
        timeout: 15000,
        encoding: "buffer",
        maxBuffer: 8 * 1024 * 1024,
      });
      await writeFile(path.join(directory, "failure.png"), screenshot.stdout);
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  for (const cleanup of [
    () => command(["shell", "am", "force-stop", application]),
    async () => {
      if (activeInstrumentation)
        await writeFile(
          path.join(directory, `${activeInstrumentation.method}.log`),
          (await activeInstrumentation.pending).output,
        );
    },
    close,
  ]) {
    try {
      await cleanup();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
}
if (failure || cleanupErrors.length)
  throw new AggregateError(
    [...(failure ? [failure] : []), ...cleanupErrors],
    "Native credential rotation verification failed",
  );
