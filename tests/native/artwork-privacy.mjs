import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { poster } from "../fixtures/artwork-media.ts";
import { sectionFolder } from "../support/library-sections.ts";

const serial = process.env.NATIVE_TEST_SERIAL;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(process.env.ANDROID_HOME);
const flavors = (process.env.NATIVE_ARTWORK_FLAVORS ?? "phone,tv").split(",");
assert(flavors.length && flavors.every((flavor) => ["phone", "tv"].includes(flavor)));
const privacyCases = [
  ["hidingProtectedLibrariesClearsRenderedArtwork", false],
  ["serverRevocationClearsRenderedProtectedArtwork", true],
  ["signingOutClearsRenderedProtectedArtworkAndCredential", false],
  ["switchingServersClearsArtworkAndRelocksSavedCredentials", false],
];
const selectedCase = process.env.NATIVE_ARTWORK_PRIVACY_CASE;
assert(selectedCase === undefined || privacyCases.some(([method]) => method === selectedCase));
process.env.NATIVE_TEST_ADMINISTRATION = "false";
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
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "wm", "dismiss-keyguard"]);
const { close, origin, api, schema, pin, database } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-artwork-privacy", schema);
const artifacts = {};
const results = [];
try {
  await mkdir(directory, { recursive: true });
  await api("/api/v1/protected-libraries/unlock", "POST", { pin });
  const library = (await api("/api/v1/libraries")).find(
    (entry) => entry.name === "Private (Private)",
  );
  assert(library);
  await poster(
    path.join(sectionFolder(path.resolve("data", schema, "native-adult"), "adult"), "poster.jpg"),
    "magenta",
  );
  await api(`/api/v1/libraries/${library.id}/scan`, "POST");
  let item;
  const scanDeadline = Date.now() + 30000;
  while (!item?.artwork) {
    item = (await api(`/api/v1/items?libraryId=${library.id}`)).items.find(
      (entry) => entry.title === "Private Fixture",
    );
    assert(Date.now() < scanDeadline, "Protected artwork fixture did not finish indexing");
    if (!item?.artwork) await new Promise((resolve) => setTimeout(resolve, 200));
  }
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
    for (const application of [id, `${id}.test`])
      assert.equal(
        (
          await command(["shell", "cmd", "package", "compile", "-m", "speed", "-f", application])
        ).trim(),
        "Success",
      );
    for (const [method, remote] of privacyCases.filter(
      ([method]) => selectedCase === undefined || method === selectedCase,
    )) {
      assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
      const before = new Set((await api("/api/v1/devices")).map((device) => device.id));
      let output;
      let failure;
      const pending = command([
        "shell",
        "am",
        "instrument",
        "-w",
        "-r",
        "-e",
        "class",
        `net.foxytail.media.ArtworkPrivacyTest#${method}`,
        "-e",
        "serverUrl",
        origin.origin,
        "-e",
        "pin",
        pin,
        "-e",
        "itemId",
        item.id,
        `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
      ]);
      void pending.then(
        (value) => {
          output = value;
        },
        (error) => {
          failure = error;
        },
      );
      try {
        const reconnect = method === "switchingServersClearsArtworkAndRelocksSavedCredentials";
        if (remote || reconnect) {
          const deadline = Date.now() + 100000;
          let ready = false;
          while (!ready) {
            if (failure) throw failure;
            assert(
              output === undefined,
              "Instrumentation finished before its protected-image barrier",
            );
            try {
              ready =
                (
                  await command(["shell", "run-as", id, "cat", "files/protected-artwork-ready"])
                ).trim() === "ready";
            } catch {
              ready = false;
            }
            assert(
              Date.now() < deadline,
              "Protected image did not reach its actual decoded-cache barrier",
            );
            if (!ready) await new Promise((resolve) => setTimeout(resolve, 200));
          }
          const devices = (await api("/api/v1/devices")).filter(
            (device) => !before.has(device.id) && !device.current && !device.revoked,
          );
          assert.equal(devices.length, 1);
          if (remote) {
            await api(`/api/v1/devices/${devices[0].id}`, "DELETE");
            const state = await database.query(
              `SELECT revoked,unlocked_until FROM "${schema}".sessions WHERE id=$1`,
              [devices[0].id],
            );
            assert.equal(state.rowCount, 1);
            assert.equal(state.rows[0].revoked, true);
            assert.equal(state.rows[0].unlocked_until, null);
          } else {
            const elevated = await database.query(
              `UPDATE "${schema}".sessions SET unlocked_until=clock_timestamp()+interval '15 minutes' WHERE id=$1 AND NOT revoked RETURNING unlocked_until`,
              [devices[0].id],
            );
            assert.equal(elevated.rowCount, 1);
            assert(elevated.rows[0].unlocked_until);
            await command(["shell", "run-as", id, "touch", "files/protected-artwork-resume"]);
          }
        }
        output = await pending;
        process.stdout.write(output);
        await writeFile(path.join(directory, `${flavor}-${method}.log`), output);
        assert.match(output, /OK \(1 test\)/);
        assert.doesNotMatch(
          output,
          /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
        );
        results.push({
          flavor,
          method,
          actualDecodedProtectedImage: true,
          decodedAndEncodedMemoryCleared: true,
          noDiskCacheEntry: true,
          secureWindow: true,
          previousImageUrlDenied: true,
          actualServerRevocation: remote,
          selfSignOut: method === "signingOutClearsRenderedProtectedArtworkAndCredential",
          reconnectRelocksResidualGrant: reconnect,
        });
      } catch (error) {
        await command(["shell", "am", "force-stop", id]);
        await writeFile(
          path.join(directory, `${flavor}-${method}.log`),
          await pending.catch(() => "Instrumentation command failed\n"),
        );
        try {
          await command([
            "pull",
            `/sdcard/Android/data/${id}/files`,
            path.join(directory, `${flavor}-${method}-failure`),
          ]);
        } catch (diagnostic) {
          await writeFile(
            path.join(directory, `${flavor}-${method}-diagnostic-error.log`),
            String(diagnostic),
          );
        }
        throw error;
      } finally {
        await command(["shell", "am", "force-stop", id]);
      }
    }
  }
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        selectedCase: selectedCase ?? null,
        artifacts,
        results,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await close();
}
