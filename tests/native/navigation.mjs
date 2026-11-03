import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const serial = process.env.NATIVE_TEST_SERIAL;
const kind = process.env.NATIVE_NAVIGATION_DEVICE;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(kind));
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
const characteristics = (await command(["shell", "getprop", "ro.build.characteristics"])).trim();
const television = (await command(["shell", "pm", "list", "features"]))
  .split(/\r?\n/)
  .some((feature) => feature.trim() === "feature:android.software.leanback");
assert.equal(television, kind === "tv");
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { close, origin, schema } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-navigation", schema);
const id = `net.foxytail.media${kind === "tv" ? ".tv" : ""}`;
const artifacts = {};
const results = [];
try {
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
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  for (const application of [id, `${id}.test`])
    assert.equal(
      (
        await command(["shell", "cmd", "package", "compile", "-m", "speed", "-f", application])
      ).trim(),
      "Success",
    );
  for (const method of [
    "navigationFitsAndOpensEveryDestination",
    ...(kind === "tv" ? ["televisionRemoteTraversesTabsAndReachesContent"] : []),
  ]) {
    await command(["shell", "am", "force-stop", id]);
    const output = await command([
      "shell",
      "am",
      "instrument",
      "-w",
      "-r",
      "-e",
      "class",
      `net.foxytail.media.NavigationTest#${method}`,
      "-e",
      "serverUrl",
      origin.origin,
      `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
    ]);
    process.stdout.write(output);
    await writeFile(path.join(directory, `${method}.log`), output);
    await command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, kind)]);
    assert.match(output, /OK \(1 test\)/);
    assert.doesNotMatch(
      output,
      /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
    );
    results.push(method);
  }
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        kind,
        characteristics,
        television,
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
