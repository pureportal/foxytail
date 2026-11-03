import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import path from "node:path";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_MUSIC_METADATA_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const execute = promisify(execFile);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
async function command(args, timeout = 60000) {
  const remote =
    args[0] === "shell"
      ? [
          "shell",
          args
            .slice(1)
            .map((value) => `'${value.replaceAll("'", "'\\''")}'`)
            .join(" "),
        ]
      : args;
  return (
    await execute(adb, ["-s", serial, ...remote], {
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
}
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
const androidUser = (await command(["shell", "am", "get-current-user"])).trim();
assert.match(androidUser, /^\d+$/);
assert.equal(
  (await command(["shell", "pm", "list", "features"])).includes(
    "feature:android.software.leanback",
  ),
  flavor === "tv",
);
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "input", "keyevent", "KEYCODE_HOME"]);
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { api, close, origin, schema } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-music-metadata", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const method = "artistAndAlbumEditsPreserveDraftsRestoreSourcesAndKeepAlbumNavigation";
const failures = [];
let cleanupPassed = true;
const result = {
  recordedAt: new Date().toISOString(),
  schema,
  flavor,
  androidUser,
  artifacts: {},
  passed: false,
  originalPreserved: false,
};
let previousKeyboardSetting;
try {
  await mkdir(directory, { recursive: true });
  if (flavor === "phone") {
    previousKeyboardSetting = (
      await command(["shell", "settings", "get", "secure", "show_ime_with_hard_keyboard"])
    ).trim();
    assert(["0", "1", "null"].includes(previousKeyboardSetting));
    await command(["shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1"]);
  }
  const deadline = performance.now() + 30000;
  while (
    !(await api("/api/v1/music/releases")).items.some((release) => release.track_count === 2)
  ) {
    assert(performance.now() < deadline, "The actual music fixture did not finish scanning");
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const originalPath = path.resolve("data", schema, "music", "track.flac");
  const original = createHash("sha256")
    .update(await readFile(originalPath))
    .digest("hex");
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ]) {
    result.artifacts[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)]);
  }
  await command(["shell", "am", "force-stop", id]);
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  const descriptor = await api("/.well-known/media-platform");
  let output = "";
  let executionError;
  try {
    output = await command(
      [
        "shell",
        "am",
        "instrument",
        "--user",
        androidUser,
        "-w",
        "-r",
        "-e",
        "class",
        `net.foxytail.media.MusicMetadataTest#${method}`,
        "-e",
        "serverUrl",
        origin.origin,
        "-e",
        "serverId",
        descriptor.server_id,
        `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
      ],
      240000,
    );
  } catch (error) {
    executionError = error;
    output = error.stdout ?? "";
  }
  await writeFile(path.join(directory, "instrumentation.log"), output);
  process.stdout.write(output);
  const diagnostics = await Promise.allSettled([
    command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, "device")]),
    command(["shell", "getprop", "ro.build.fingerprint"]),
  ]);
  result.diagnosticsCollected = diagnostics[0].status === "fulfilled";
  if (diagnostics[1].status === "fulfilled") result.fingerprint = diagnostics[1].value.trim();
  if (executionError) throw executionError;
  assert.match(output, /OK \(1 test\)/);
  assert.doesNotMatch(
    output,
    /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
  );
  assert(
    result.diagnosticsCollected,
    "Installed checks passed but their diagnostics could not be collected",
  );
  const artist = (await api("/api/v1/music/artists")).items.find(
    (entry) => entry.name === "Canonical native artist",
  );
  assert(artist);
  const release = (await api("/api/v1/music/releases")).items.find(
    (entry) => entry.title === "Test Album",
  );
  assert(release);
  const metadata = await api(`/api/v1/music/metadata/release/${release.id}`);
  assert.deepEqual(metadata.overrides, {});
  assert.equal(metadata.fields.label, "Current native source");
  assert.equal(
    createHash("sha256")
      .update(await readFile(originalPath))
      .digest("hex"),
    original,
  );
  Object.assign(result, {
    passed: true,
    originalPreserved: true,
    originalSha256: original,
    artistId: artist.id,
    releaseId: release.id,
    revision: metadata.revision,
  });
} catch (error) {
  failures.push(error);
  result.error = String(error.message).split("\n")[0];
} finally {
  try {
    await command(["shell", "am", "force-stop", id]);
  } catch (error) {
    cleanupPassed = false;
    failures.push(error);
  }
  if (previousKeyboardSetting !== undefined)
    try {
      await command(
        previousKeyboardSetting === "null"
          ? ["shell", "settings", "delete", "secure", "show_ime_with_hard_keyboard"]
          : [
              "shell",
              "settings",
              "put",
              "secure",
              "show_ime_with_hard_keyboard",
              previousKeyboardSetting,
            ],
      );
    } catch (error) {
      cleanupPassed = false;
      failures.push(error);
    }
  try {
    await close();
  } catch (error) {
    cleanupPassed = false;
    failures.push(error);
  }
  await mkdir(directory, { recursive: true });
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify({ ...result, cleanupPassed }, null, 2) + "\n",
  );
}
if (failures.length)
  throw new AggregateError(failures, "Installed music metadata verification failed");
