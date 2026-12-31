import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { connectionArguments } from "./connection.mjs";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_PLAYLIST_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const browsingMethods = [
  "playlistsLoadWhileScrolling",
  "playlistSearchFindsLiteralNamesAndShowsEmptyResults",
];
const methods = [
  "smartRulesPersistAndFollowFavorites",
  "smartPlaylistPlaysBeforeConfirmedDeletion",
  "everyRuleFieldAndCreditRolePersistsThroughTheNativeEditor",
  "deletingAnEditedPlaylistDoesNotOpenTheNextPlaylistEditor",
  ...browsingMethods,
];
const selected = process.env.NATIVE_PLAYLIST_METHODS?.split(",") ?? methods;
assert(
  selected.length &&
    new Set(selected).size === selected.length &&
    selected.every((method) => methods.includes(method)),
);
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
const { api, close, origin, schema } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-smart-playlists", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const artifacts = {};
const results = [];
let previousKeyboardSetting;
const failures = [];
try {
  if (flavor === "phone") {
    previousKeyboardSetting = (
      await command(["shell", "settings", "get", "secure", "show_ime_with_hard_keyboard"])
    ).trim();
    assert(["0", "1", "null"].includes(previousKeyboardSetting));
    await command(["shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1"]);
  }
  await mkdir(path.join(directory, flavor), { recursive: true });
  const descriptor = await api("/.well-known/media-platform");
  const scanDeadline = performance.now() + 30000;
  let ready = false;
  while (performance.now() < scanDeadline) {
    if ((await api("/api/v1/albums")).items.some((release) => release.trackCount === 2)) {
      ready = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert(ready, "The real two-track music fixture did not finish scanning");
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ]) {
    console.log(`Installing ${path.basename(file)}`);
    artifacts[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)]);
  }
  for (const application of [id, `${id}.test`])
    assert.equal(
      (
        await command(
          ["shell", "cmd", "package", "compile", "-m", "speed", "-f", application],
          180000,
        )
      ).trim(),
      "Success",
    );
  let browsingSeeded = false;
  for (const method of methods.filter((method) => selected.includes(method))) {
    if (browsingMethods.includes(method) && !browsingSeeded) {
      for (let offset = 0; offset < 101; offset += 10)
        await Promise.all(
          Array.from({ length: Math.min(10, 101 - offset) }, (_, index) =>
            api("/api/v1/playlists", "POST", {
              name: `Native browse ${String(offset + index).padStart(4, "0")}`,
              definition: { kind: "manual", items: [] },
            }),
          ),
        );
      await api("/api/v1/playlists", "POST", {
        name: "Native literal %_\\ α",
        definition: { kind: "manual", items: [] },
      });
      browsingSeeded = true;
    }
    console.log(`Running ${flavor} smart playlist case ${method}`);
    await command(["shell", "am", "force-stop", id]);
    assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
    const connection = await connectionArguments(flavor, api, origin);
    let executionError;
    let output = "";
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
          `net.foxytail.media.SmartPlaylistsTest#${method}`,
          ...connection,
          "-e",
          "serverId",
          descriptor.server_id,
          `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
        ],
        360000,
      );
    } catch (error) {
      executionError = error;
      output = error.stdout ?? "";
      await writeFile(
        path.join(directory, `${method}-execution-error.json`),
        JSON.stringify({ code: error.code, killed: error.killed, signal: error.signal }, null, 2) +
          "\n",
      );
    }
    process.stdout.write(output);
    await writeFile(path.join(directory, `${method}.log`), output);
    const diagnostics = await Promise.allSettled([
      command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, flavor, method)]),
    ]);
    if (diagnostics[0].status === "rejected")
      await writeFile(
        path.join(directory, `${method}-diagnostics-error.json`),
        JSON.stringify(
          { code: diagnostics[0].reason.code, stderr: diagnostics[0].reason.stderr },
          null,
          2,
        ) + "\n",
      );
    if (executionError) throw executionError;
    assert.match(output, /OK \(1 test\)/);
    assert.doesNotMatch(
      output,
      /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
    );
    assert.equal(
      diagnostics[0].status,
      "fulfilled",
      "Installed checks passed but their diagnostics could not be collected",
    );
    results.push(method);
    await writeFile(
      path.join(directory, "progress.json"),
      JSON.stringify(
        { recordedAt: new Date().toISOString(), schema, flavor, androidUser, artifacts, results },
        null,
        2,
      ) + "\n",
    );
  }
  const { items: summaries } = await api(
    "/api/v1/playlists?query=" + encodeURIComponent("Native combined rules"),
  );
  const combined = summaries.find((playlist) => playlist.name === "Native combined rules");
  const combinedFields = combined
    ? (await api(`/api/v1/playlists/${combined.id}`)).rules.conditions.map((rule) => rule.field)
    : [];
  if (selected.includes(methods[2]))
    assert.deepEqual(combinedFields, ["library", "artist", "album", "year", "title", "favorite"]);
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        flavor,
        androidUser,
        artifacts,
        results,
        combinedFields,
        fingerprint: (await command(["shell", "getprop", "ro.build.fingerprint"])).trim(),
      },
      null,
      2,
    ) + "\n",
  );
} catch (error) {
  failures.push(error);
} finally {
  try {
    await command(["shell", "am", "force-stop", id]);
  } catch (error) {
    failures.push(error);
  }
  try {
    if (previousKeyboardSetting !== undefined)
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
    failures.push(error);
  }
  try {
    await close();
  } catch (error) {
    failures.push(error);
  }
}
if (failures.length === 1) throw failures[0];
if (failures.length > 1)
  throw new AggregateError(failures, "Installed playlist verification failed");
