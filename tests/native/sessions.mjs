import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

const serial = process.env.NATIVE_TEST_SERIAL;
if (!serial || !/^emulator-\d+$/.test(serial) || !process.env.ANDROID_HOME)
  throw new Error("Select an isolated Android emulator with NATIVE_TEST_SERIAL and ANDROID_HOME");
const flavors = (process.env.NATIVE_SESSION_FLAVORS ?? "phone,tv").split(",");
if (!flavors.length || flavors.some((flavor) => !["phone", "tv"].includes(flavor)))
  throw new Error("Invalid native session flavors");
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
async function command(args, timeout = 60000) {
  try {
    return (
      await execute(adb, ["-s", serial, ...args], {
        timeout,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      })
    ).stdout;
  } catch {
    throw new Error("Native session device command failed");
  }
}
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "wm", "dismiss-keyguard"]);
const { api, close, database, origin, pin, schema, resetProtectedPin } =
  await import("./start.mjs");
const directory = path.resolve("test-results", "native-sessions", schema);
const results = [];
const artifacts = {};
try {
  await mkdir(directory, { recursive: true });
  for (const flavor of flavors) {
    const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
    const apks = path.resolve("apps/android/android/app/build/outputs/apk");
    for (const file of [
      path.join(apks, flavor, "debug", `app-${flavor}-debug.apk`),
      path.join(apks, "androidTest", flavor, "debug", `app-${flavor}-debug-androidTest.apk`),
    ]) {
      artifacts[path.relative(process.cwd(), file).replaceAll(path.sep, "/")] = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      await command(["install", "-r", file]);
    }
    assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
    for (const application of [id, `${id}.test`])
      assert.equal(
        (
          await command(["shell", "cmd", "package", "compile", "-m", "speed", "-f", application])
        ).trim(),
        "Success",
      );
    for (const [method, marker, revoked] of [
      ["serverRevocationStopsMusicAndRemovesTheCredential", "session-music-ready", true],
      ["serverRevocationClearsAnIdleProtectedView", "session-private-ready", true],
      ["pinResetClearsAnIdleProtectedViewWithoutServerRevocation", "session-policy-ready", false],
      [
        "libraryGrantRemovalClearsAnIdleProtectedViewWithoutServerRevocation",
        "session-grant-ready",
        false,
      ],
    ]) {
      const before = new Set((await api("/api/v1/devices")).map((device) => device.id));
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
          `net.foxytail.media.SessionRevocationTest#${method}`,
          "-e",
          "serverUrl",
          origin.origin,
          "-e",
          "pin",
          pin,
          `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
        ],
        180000,
      );
      let output;
      let failure;
      void pending.then(
        (value) => {
          output = value;
        },
        (error) => {
          failure = error;
        },
      );
      try {
        let ready = false;
        const deadline = performance.now() + 100000;
        while (!ready && performance.now() < deadline) {
          if (failure) throw failure;
          if (output !== undefined) throw new Error("Native session test ended before revocation");
          try {
            ready =
              (await command(["shell", "run-as", id, "cat", `files/${marker}`])).trim() === "ready";
          } catch {
            ready = false;
          }
          if (!ready) await new Promise((resolve) => setTimeout(resolve, 500));
        }
        assert(ready, "Native session test did not reach its revocation barrier");
        const devices = (await api("/api/v1/devices")).filter(
          (device) => !before.has(device.id) && !device.revoked && !device.current,
        );
        assert.equal(devices.length, 1);
        if (revoked) await api(`/api/v1/devices/${devices[0].id}`, "DELETE");
        else if (marker === "session-grant-ready") {
          const target = await database.query(
            `SELECT s.profile_id,l.id library_id,p.permissions_version FROM "${schema}".sessions s
              JOIN "${schema}".profiles p ON p.id=s.profile_id
              JOIN "${schema}".library_grants g ON g.profile_id=p.id
              JOIN "${schema}".libraries l ON l.id=g.library_id
              WHERE s.id=$1 AND l.protected`,
            [devices[0].id],
          );
          assert.equal(target.rowCount, 1);
          const { profile_id, library_id, permissions_version } = target.rows[0];
          await api(`/api/v1/libraries/${library_id}/grants`, "PUT", { profile_id, allow: false });
          const changed = await database.query(
            `SELECT permissions_version FROM "${schema}".profiles WHERE id=$1`,
            [profile_id],
          );
          assert.notEqual(changed.rows[0].permissions_version, permissions_version);
        } else await resetProtectedPin();
        process.stdout.write(`Applied the server session change to ${flavor} during ${method}.\n`);
        output = await pending;
        await writeFile(path.join(directory, `${flavor}-${method}.log`), output);
        process.stdout.write(output);
        assert(
          /OK \(1 test\)/.test(output) &&
            !/FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/.test(
              output,
            ),
          "Native session assertions failed",
        );
        const session = await database.query(
          `SELECT revoked,unlocked_until FROM "${schema}".sessions WHERE id=$1`,
          [devices[0].id],
        );
        assert.equal(session.rowCount, 1);
        assert.equal(session.rows[0].revoked, revoked);
        assert.equal(session.rows[0].unlocked_until, null);
        results.push({
          flavor,
          method,
          actualServerRevocation: revoked,
          actualPinReset: marker === "session-policy-ready",
          actualGrantRemoval: marker === "session-grant-ready",
          elapsedMillis: Math.round(performance.now() - started),
        });
        if (marker === "session-grant-ready") {
          const target = await database.query(
            `SELECT profile_id FROM "${schema}".sessions WHERE id=$1`,
            [devices[0].id],
          );
          const libraries = await database.query(
            `SELECT id FROM "${schema}".libraries WHERE protected`,
          );
          assert.equal(libraries.rowCount, 1);
          await api(`/api/v1/libraries/${libraries.rows[0].id}/grants`, "PUT", {
            profile_id: target.rows[0].profile_id,
            allow: true,
          });
        }
      } catch (error) {
        await command(["shell", "am", "force-stop", id]);
        output = await pending.catch(() => "Instrumentation command failed\n");
        await writeFile(path.join(directory, `${flavor}-${method}.log`), output);
        await command([
          "pull",
          `/sdcard/Android/data/${id}/files`,
          path.join(directory, `${flavor}-${method}`),
        ]);
        throw error;
      }
    }
  }
  const evidence =
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        serial,
        trustedTls: true,
        administrationConsent: false,
        artifacts,
        results,
        qualifiesPhysicalPlayback: false,
        qualifiesTvRemoteInput: false,
      },
      null,
      2,
    ) + "\n";
  await writeFile(path.join(directory, "evidence.json"), evidence);
  await writeFile("test-results/native-sessions.json", evidence);
  process.stdout.write("Installed native session revocation verification passed.\n");
} finally {
  await close();
}
