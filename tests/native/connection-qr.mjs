import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const kind = process.env.NATIVE_NAVIGATION_DEVICE;
const serial = process.env.NATIVE_TEST_SERIAL;
assert(["phone", "tv"].includes(kind));
assert.match(serial ?? "", /^emulator-\d+$/);
assert(process.env.ANDROID_HOME);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
const command = async (args) =>
  (
    await execute(adb, ["-s", serial, ...args], {
      windowsHide: true,
      timeout: 180000,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
const television = (await command(["shell", "pm", "list", "features"]))
  .split(/\r?\n/)
  .some((feature) => feature.trim() === "feature:android.software.leanback");
assert.equal(television, kind === "tv");
process.env.NATIVE_TEST_AUTO_APPROVE = "false";
const { close, origin, schema, database, api } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-connection-qr", schema);
const id = `net.foxytail.media${kind === "tv" ? ".tv" : ""}`;
const artifacts = {};
const results = [];
async function counts() {
  return (
    await database.query(
      `SELECT (SELECT count(*)::int FROM ${schema}.pairing WHERE device_name IN ('Android','Android TV')) pairings,(SELECT count(*)::int FROM ${schema}.sessions WHERE device) sessions`,
    )
  ).rows[0];
}
try {
  const discovery = await api("/.well-known/media-platform");
  const serverId = discovery.server_id;
  assert.match(serverId, /^[a-f0-9-]{36}$/);
  await mkdir(directory, { recursive: true });
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${kind}/debug/app-${kind}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${kind}/debug/app-${kind}-debug-androidTest.apk`,
  ]) {
    artifacts[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)]);
  }
  for (const application of [id, `${id}.test`])
    assert.equal(
      (await command(["shell", "cmd", "package", "compile", "-m", "speed", application])).trim(),
      "Success",
    );
  for (const method of kind === "phone"
    ? [
        "deniedCameraAndCloseKeepTheManualAddressEditable",
        "theCameraProposesAnAddressBeforeExplicitPairing",
      ]
    : ["televisionQrContainsOnlyThePublicActivationCode"]) {
    await command(["shell", "am", "force-stop", id]);
    assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
    const before = await counts();
    const child = spawn(
      adb,
      [
        "-s",
        serial,
        "shell",
        "am",
        "instrument",
        "-w",
        "-r",
        "-e",
        "class",
        `net.foxytail.media.ConnectionQrTest#${method}`,
        "-e",
        "serverUrl",
        origin.origin,
        "-e",
        "serverId",
        serverId,
        `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
      ],
      { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] },
    );
    let text = "";
    let finished = false;
    let hostFailure;
    const handled = new Set();
    let approved = false;
    const completion = once(child, "exit").then(([code]) => {
      finished = true;
      return code;
    });
    const deadline = performance.now() + 90000;
    child.stdout.on("data", (chunk) => {
      text += chunk;
      process.stdout.write(chunk);
    });
    child.stderr.on("data", (chunk) => {
      text += chunk;
      process.stderr.write(chunk);
    });
    try {
      while (!finished && performance.now() < deadline) {
        for (const name of ["qr-proposal", "qr-television-reviewed"]) {
          if (handled.has(name)) continue;
          const ready = (
            await command([
              "shell",
              "run-as",
              id,
              "sh",
              "-c",
              `'test -f files/${name}.ready && echo ready || echo waiting'`,
            ])
          ).trim();
          if (ready !== "ready") continue;
          const actual = await counts();
          if (name === "qr-proposal")
            assert.deepEqual(
              actual,
              before,
              "Scanning an address must not contact pairing or create a session",
            );
          else {
            assert.equal(actual.pairings, before.pairings + 1);
            assert.equal(actual.sessions, before.sessions);
            const displayedFile = path.join(directory, "qr-television-code.json");
            await command([
              "pull",
              `/sdcard/Android/data/${id}/files/qr-television-code.json`,
              displayedFile,
            ]);
            const displayed = JSON.parse(await readFile(displayedFile, "utf8"));
            const pending = await database.query(
              `SELECT user_code,status FROM ${schema}.pairing WHERE device_name='Android TV' ORDER BY expires_at DESC LIMIT 1`,
            );
            assert.equal(displayed.publicCode, pending.rows[0].user_code);
            assert.equal(pending.rows[0].status, "pending");
            assert.equal(
              displayed.activationUrl,
              `${origin.origin}/activate?code=${displayed.publicCode}`,
            );
          }
          handled.add(name);
          await command(["shell", "run-as", id, "touch", `files/${name}.checked`]);
        }
        if (!approved && (handled.has("qr-proposal") || handled.has("qr-television-reviewed"))) {
          const pending = await database.query(
            `SELECT user_code,device_name FROM ${schema}.pairing WHERE status='pending' AND device_name IN ('Android','Android TV') ORDER BY expires_at DESC LIMIT 1`,
          );
          if (pending.rowCount) {
            const review = await api(
              `/api/v1/device-pairings/challenge?code=${pending.rows[0].user_code}`,
            );
            assert.equal(review.device_name, kind === "tv" ? "Android TV" : "Android");
            await api("/api/v1/device-pairings/approve", "POST", {
              user_code: review.user_code,
              administration: false,
            });
            approved = true;
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 150));
      }
      assert(finished, "Installed QR check did not finish before its deadline");
    } catch (error) {
      hostFailure = error;
      await command(["shell", "am", "force-stop", id]);
    }
    const exitCode = await completion;
    await writeFile(path.join(directory, `${method}.log`), text);
    let evidenceError;
    try {
      await command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, method)]);
    } catch (error) {
      evidenceError = error;
    }
    if (hostFailure) throw hostFailure;
    assert.equal(exitCode, 0);
    assert.match(text, /OK \(1 test\)/);
    assert.doesNotMatch(
      text,
      /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
    );
    if (evidenceError) throw evidenceError;
    const after = await counts();
    if (method === "deniedCameraAndCloseKeepTheManualAddressEditable")
      assert.deepEqual(after, before);
    else {
      assert(approved);
      assert.equal(after.pairings, before.pairings + 1);
      assert.equal(after.sessions, before.sessions + 1);
    }
    results.push({
      method,
      before,
      after,
      hostReviewedAndApproved: approved,
      barriers: [...handled],
    });
  }
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        kind,
        schema,
        fingerprint: (await command(["shell", "getprop", "ro.build.fingerprint"])).trim(),
        artifacts,
        results,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await command(["shell", "am", "force-stop", id]);
  await close();
}
