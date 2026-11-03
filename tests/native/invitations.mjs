import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { expect } from "@playwright/test";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_INVITATION_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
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
assert.match(avd, /foxytail/i, "Use an isolated Foxytail test emulator");
assert.equal(
  (await command(["shell", "pm", "list", "features"])).includes(
    "feature:android.software.leanback",
  ),
  flavor === "tv",
);
process.env.NATIVE_TEST_AUTO_APPROVE = "false";
process.env.NATIVE_TEST_CONNECTION_ONLY = "true";
const { api, close, database, origin, schema, observeApiRequests } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-invitations", schema);
const application = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const hashes = {};
const outcomes = [];
let invitationCode = "";
let removeObserver;
let failure;
let activeInstrumentation;
const claims = [];
const cleanupErrors = [];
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
  const issuer = await api("/api/v1/auth/me");
  const invitation = await api("/api/v1/auth/device/invitations", "POST");
  const uri = new URL(invitation.invitation_uri);
  assert.equal(uri.origin, origin.origin);
  invitationCode = new URLSearchParams(uri.hash.slice(1)).get("invitation");
  assert.match(invitationCode, /^[a-f0-9]{64}$/);
  removeObserver = observeApiRequests("/api/v1/auth/device/invitations/claim", (request) => {
    const body = JSON.parse(request.body ?? "{}");
    claims.push({
      status: request.status,
      expectedServer: body.server_id === descriptor.server_id,
      expectedReference: body.invitation_code === invitationCode,
    });
  });
  for (const method of [
    "invitationWaitsForConsentBeforeSavingCredentials",
    "aRestartRestoresTheInvitationCredential",
  ]) {
    await command(["shell", "am", "force-stop", application]);
    if (method === "invitationWaitsForConsentBeforeSavingCredentials") {
      await command(["shell", "run-as", application, "mkdir", "-p", "files"]);
      const writer = spawn(
        adb,
        ["-s", serial, "shell", "run-as", application, "tee", "files/invitation-input.json"],
        { windowsHide: true, timeout: 30000, stdio: ["pipe", "ignore", "ignore"] },
      );
      const written = once(writer, "exit");
      let inputFailure;
      writer.stdin.on("error", (error) => {
        inputFailure = error;
        writer.kill();
      });
      writer.stdin.end(JSON.stringify({ invitationUri: invitation.invitation_uri }));
      const [status] = await written;
      if (inputFailure) throw inputFailure;
      assert.equal(status, 0, "Could not deliver the private invitation input");
    }
    let complete = false;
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
        `net.foxytail.media.DeviceInvitationTest#${method}`,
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
          return { output: typeof error.stdout === "string" ? error.stdout : "" };
        },
      )
      .finally(() => {
        complete = true;
      });
    activeInstrumentation = { method, pending };
    if (method === "invitationWaitsForConsentBeforeSavingCredentials") {
      let review;
      await expect
        .poll(
          async () => {
            if (complete)
              throw instrumentFailure ?? new Error("Native test stopped before invitation review");
            try {
              review = JSON.parse(
                await command([
                  "shell",
                  "run-as",
                  application,
                  "cat",
                  "files/invitation-review.json",
                ]),
              );
              return true;
            } catch (error) {
              if (String(error.stderr).includes("No such file")) return false;
              throw error;
            }
          },
          { timeout: 45000 },
        )
        .toBe(true);
      const stored = await api(`/api/v1/auth/device/invitations/${invitation.id}`);
      assert.equal(stored.status, "claimed");
      assert.equal(stored.user_code, review.userCode);
      const before = (
        await database.query(`SELECT session_id FROM ${schema}.pairing WHERE invitation_id=$1`, [
          invitation.id,
        ])
      ).rows;
      assert.equal(before.length, 1);
      assert.equal(before[0].session_id, null);
      await api("/api/v1/auth/device/approve", "POST", { user_code: stored.user_code });
      await command(["shell", "run-as", application, "touch", "files/invitation-approved"]);
    }
    const result = await pending;
    await writeFile(
      path.join(directory, `${method}.log`),
      result.output.replaceAll(invitationCode, "[redacted]"),
    );
    activeInstrumentation = null;
    if (instrumentFailure) throw instrumentFailure;
    assert.match(result.output, /OK \(1 test\)/);
    const record = JSON.parse(
      await command([
        "shell",
        "run-as",
        application,
        "cat",
        `files/${method.startsWith("aRestart") ? "invitation-restored" : "invitation-stored"}.json`,
      ]),
    );
    const rows = (
      await database.query(
        `SELECT s.token_hash,s.administration,s.unlocked_until,s.profile_id,s.account_id FROM ${schema}.sessions s JOIN ${schema}.pairing p ON p.session_id=s.id WHERE p.invitation_id=$1 AND p.status='consumed' AND NOT s.revoked`,
        [invitation.id],
      )
    ).rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].token_hash, record.credentialSha256);
    assert.equal(rows[0].administration, false);
    assert.equal(rows[0].unlocked_until, null);
    assert.equal(rows[0].account_id, issuer.account_id);
    assert.equal(rows[0].profile_id, issuer.profile_id);
    outcomes.push({
      method,
      elapsedMilliseconds: performance.now() - started,
      credentialMatchesIssuedSession: true,
    });
  }
  assert.deepEqual(claims, [{ status: 200, expectedServer: true, expectedReference: true }]);
  await writeFile(
    path.join(directory, "result.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        avd,
        flavor,
        hashes,
        outcomes,
        claims,
        certificateVerificationUnchanged: true,
        qualifiesPhysicalDevices: false,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(`Native invitation checks passed: ${directory}`);
} catch (error) {
  failure = new Error(
    String(error.stack ?? error).replaceAll(invitationCode || "[no invitation]", "[redacted]"),
  );
} finally {
  removeObserver?.();
  if (failure) {
    try {
      const snapshot = await execute(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
        windowsHide: true,
        timeout: 15000,
        encoding: "buffer",
        maxBuffer: 8 * 1024 * 1024,
      });
      await writeFile(path.join(directory, "failure.png"), snapshot.stdout);
      await writeFile(
        path.join(directory, "failure.json"),
        JSON.stringify(
          { recordedAt: new Date().toISOString(), flavor, claims, error: failure.message },
          null,
          2,
        ) + "\n",
      );
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
  for (const cleanup of [
    () => command(["shell", "am", "force-stop", application]),
    async () => {
      if (!activeInstrumentation) return;
      const result = await activeInstrumentation.pending;
      await writeFile(
        path.join(directory, `${activeInstrumentation.method}.log`),
        result.output.replaceAll(invitationCode || "[no invitation]", "[redacted]"),
      );
    },
    () => command(["shell", "run-as", application, "rm", "-f", "files/invitation-input.json"]),
    close,
  ]) {
    try {
      await cleanup();
    } catch (error) {
      cleanupErrors.push(error);
    }
  }
}
const failures = [...(failure ? [failure] : []), ...cleanupErrors];
if (failures.length) throw new AggregateError(failures, "Native invitation verification failed");
