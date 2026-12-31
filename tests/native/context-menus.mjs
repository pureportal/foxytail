import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { androidShellArgument } from "./arguments.mjs";
import { connectionArguments } from "./connection.mjs";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_RELEASE_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
async function command(args, timeout = 60000) {
  const remote =
    args[0] === "shell" ? ["shell", args.slice(1).map(androidShellArgument).join(" ")] : args;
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
const { api, close, origin, schema } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-context-menus", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const title = "Synthetic Movie";
let failure;
try {
  await mkdir(directory, { recursive: true });
  const movie = async () =>
    (await api("/api/v1/movies")).items.find((entry) => entry.title === title);
  for (let attempt = 0; attempt < 120 && !(await movie()); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 1000));
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ])
    await command(["install", "-r", path.resolve(file)]);
  await command(["shell", "am", "force-stop", id]);
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  const output = await command(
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
      "net.foxytail.media.ContextMenuTest#posterLongPressOffersTitleActionsOnly",
      ...(await connectionArguments(flavor, api, origin)),
      "-e",
      "movieTitle",
      title,
      `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
    ],
    360000,
  );
  process.stdout.write(output);
  await writeFile(path.join(directory, "instrumentation.log"), output);
  await Promise.allSettled([
    command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, flavor)]),
  ]);
  assert.match(output, /OK \(1 test\)/);
  const saved = (await api("/api/v1/watchlist-items")).items ?? [];
  assert(!JSON.stringify(saved).includes(title), JSON.stringify(saved));
} catch (error) {
  failure = error;
} finally {
  const cleanup = await Promise.allSettled([command(["shell", "am", "force-stop", id]), close()]);
  const errors = cleanup
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason);
  if (errors.length)
    failure = new AggregateError(
      [...(failure ? [failure] : []), ...errors],
      "Native context menus or cleanup failed",
    );
}
if (failure) throw failure;
console.log(`${flavor} long-press menus verified.`);
