import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_PAIRING_FLAVOR;
const cancellation = process.env.NATIVE_PAIRING_CANCEL === "true";
assert([undefined, "true", "false"].includes(process.env.NATIVE_PAIRING_CANCEL));
assert(serial && /^emulator-\d+$/.test(serial));
assert(flavor === "phone" || flavor === "tv");
assert(process.env.ANDROID_HOME);
const execute = promisify(execFile);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
async function command(args, timeout = 30000) {
  return (
    await execute(adb, ["-s", serial, ...args], {
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
}
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
assert.match((await command(["shell", "getprop", "ro.boot.qemu.avd_name"])).trim(), /foxytail/i);
const features = await command(["shell", "pm", "list", "features"]);
assert.equal(features.includes("feature:android.software.leanback"), flavor === "tv");
process.env.NATIVE_TEST_AUTO_APPROVE = "false";
process.env.NATIVE_TEST_CONNECTION_ONLY = "true";
const { api, close, database, origin, schema } = await import("./start.mjs");
const directory = path.resolve(
  cancellation
    ? "test-results/native-pairing-cancellation"
    : "test-results/native-pairing-recovery",
  schema,
);
await mkdir(directory, { recursive: true });
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const results = [];
const phases = [];
const artifacts = {};
let originalMode;
let failure;
async function ready(file) {
  try {
    return (await command(["shell", "run-as", id, "cat", `files/${file}`])).trim() === "ready";
  } catch (error) {
    if (String(error.stderr).includes("No such file")) return false;
    throw error;
  }
}
try {
  const descriptor = await api("/.well-known/media-platform");
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ]) {
    artifacts[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)], 60000);
  }
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  for (const method of cancellation
    ? ["aPendingChallengeCanBeCancelled", "aFailedDiskWriteCanBeCancelled"]
    : ["aFailedDiskWriteRetriesTheReceivedApproval", "aFreshProcessReusesTheDurableCredential"]) {
    await command(["shell", "am", "force-stop", id]);
    const started = performance.now();
    let finished = false;
    let instrumentationOutput = "";
    let instrumentationFailure;
    const pending = command(
      [
        "shell",
        "am",
        "instrument",
        "-w",
        "-r",
        "-e",
        "class",
        `net.foxytail.media.PairingRecoveryTest#${method}`,
        "-e",
        "serverUrl",
        origin.origin,
        "-e",
        "serverId",
        descriptor.server_id,
        `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
      ],
      120000,
    );
    void pending.then(
      (output) => {
        instrumentationOutput = output;
        finished = true;
      },
      (error) => {
        instrumentationFailure = error;
        finished = true;
      },
    );
    if (method.startsWith("aFailedDiskWrite")) {
      for (const [file, acknowledge] of [
        ["pairing-write-ready", "pairing-write-approved"],
        ["pairing-write-failed", "pairing-write-restored"],
      ]) {
        const deadline = performance.now() + 60000;
        while (!(await ready(file))) {
          if (instrumentationFailure) throw instrumentationFailure;
          assert(
            !finished,
            `The pairing test stopped before its storage barrier:\n${instrumentationOutput}`,
          );
          assert(performance.now() < deadline, "The pairing storage barrier was not reached");
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
        if (file === "pairing-write-ready") {
          originalMode = (
            await command(["shell", "run-as", id, "stat", "-c", "%a", "shared_prefs"])
          ).trim();
          assert(/^[0-7]{3}$/.test(originalMode));
          await command(["shell", "run-as", id, "chmod", "500", "shared_prefs"]);
          assert.equal(
            (await command(["shell", "run-as", id, "stat", "-c", "%a", "shared_prefs"])).trim(),
            "500",
          );
          const pendingCodes = (
            await database.query(`SELECT user_code FROM "${schema}".pairing WHERE status='pending'`)
          ).rows;
          assert.equal(pendingCodes.length, 1);
          await api("/api/v1/auth/device/approve", "POST", {
            user_code: pendingCodes[0].user_code,
            administration: false,
          });
          phases.push({ phase: "write-denied", mode: "500", originalMode });
        } else {
          const sessions = (
            await database.query(`SELECT administration FROM "${schema}".sessions WHERE device`)
          ).rows;
          assert.equal(sessions.length, 1);
          assert.equal(sessions[0].administration, false);
          if (!cancellation) {
            const expired = await database.query(
              `UPDATE "${schema}".sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE device AND NOT revoked`,
            );
            assert.equal(expired.rowCount, 1);
          }
          await command(["shell", "run-as", id, "chmod", originalMode, "shared_prefs"]);
          phases.push({
            phase: "permission-restored",
            mode: originalMode,
            sessions: sessions.length,
            accessExpiredBeforeRetry: !cancellation,
          });
        }
        await command(["shell", "run-as", id, "touch", `files/${acknowledge}`]);
      }
    }
    const output = await pending;
    process.stdout.write(output);
    await writeFile(path.join(directory, `${method}.log`), output);
    assert(
      /OK \(1 test\)/.test(output) && !/FAILURES!!!|Process crashed|shortMsg=/.test(output),
      "Installed pairing recovery failed",
    );
    if (cancellation) {
      const proof = JSON.parse(
        await command(["shell", "run-as", id, "cat", "files/pairing-cancelled.json"]),
      );
      assert.equal(proof.credentialAbsent, true);
      const rows = (
        await database.query(
          `SELECT p.status,p.session_id,s.revoked,s.unlocked_until FROM "${schema}".pairing p LEFT JOIN "${schema}".sessions s ON s.id=p.session_id WHERE p.user_code=$1`,
          [proof.userCode],
        )
      ).rows;
      assert.equal(rows.length, 1);
      assert.equal(rows[0].status, "cancelled");
      if (method.startsWith("aFailed")) {
        assert(rows[0].session_id);
        assert.equal(rows[0].revoked, true);
        assert.equal(rows[0].unlocked_until, null);
      } else assert.equal(rows[0].session_id, null);
      results.push({
        method,
        elapsedMillis: Math.round(performance.now() - started),
        challengeCancelled: true,
        issuedSessionRevoked: rows[0].revoked === true,
        credentialAbsent: true,
      });
      continue;
    }
    const name = method.startsWith("aFailed")
      ? "pairing-write-recovered.json"
      : "pairing-write-reopened.json";
    const proof = JSON.parse(await command(["shell", "run-as", id, "cat", `files/${name}`]));
    const sessions = (
      await database.query(
        `SELECT token_hash,administration,unlocked_until FROM "${schema}".sessions WHERE device`,
      )
    ).rows;
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].token_hash, proof.credentialSha256);
    assert.equal(sessions[0].administration, false);
    assert.equal(sessions[0].unlocked_until, null);
    const challenges = (await database.query(`SELECT status FROM "${schema}".pairing`)).rows;
    assert.equal(challenges.length, 1);
    assert.equal(challenges[0].status, "consumed");
    const rotations = await database.query(
      `SELECT count(*)::int AS count FROM "${schema}".device_refresh_credentials WHERE used_at IS NOT NULL`,
    );
    assert.equal(rotations.rows[0].count, 1);
    results.push({
      method,
      elapsedMillis: Math.round(performance.now() - started),
      credentialSha256: proof.credentialSha256,
      sessions: 1,
      challenges: 1,
      renewedAfterInitialStorageFailure: true,
    });
  }
} catch (error) {
  failure = error;
} finally {
  if (originalMode) {
    try {
      await command(["shell", "run-as", id, "chmod", originalMode, "shared_prefs"]);
    } catch (error) {
      failure = new AggregateError(
        [...(failure ? [failure] : []), error],
        "Pairing test permissions could not be restored",
      );
    }
  }
  if (failure) {
    await command(["shell", "am", "force-stop", id]);
    try {
      await command([
        "pull",
        `/sdcard/Android/data/${id}/files`,
        path.join(directory, "diagnostics"),
      ]);
    } catch (error) {
      await writeFile(path.join(directory, "artifact-error.txt"), String(error));
    }
  }
  try {
    await close();
  } catch (error) {
    failure = new AggregateError(
      [...(failure ? [failure] : []), error],
      "Pairing fixture cleanup failed",
    );
  }
}
await writeFile(
  path.join(directory, "evidence.json"),
  JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      schema,
      flavor,
      mode: cancellation ? "cancellation" : "storage-recovery",
      artifacts,
      phases,
      results,
      passed: !failure,
      trustedTls: true,
      realPostgreSqlAndRedis: true,
      physicalDeviceQualified: false,
    },
    null,
    2,
  ) + "\n",
);
if (failure) throw failure;
process.stdout.write(
  `Installed ${flavor} ${cancellation ? "pending and issued pairing cancellation" : "disk-failure pairing and fresh-process recovery"} passed.\n`,
);
