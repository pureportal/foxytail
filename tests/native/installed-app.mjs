import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { androidShellArgument } from "./arguments.mjs";
import { actAsPhone, actAsTelevision } from "./remote-devices.mjs";

const cases = {
  phone: [
    "PersonalFeaturesTest#homeRowsAreChosen",
    "PersonalFeaturesTest#theInboxAndComingUpOpen",
    "PersonalFeaturesTest#newsReachesThePhone",
    "VideoPlayerTest#aVideoMovesFromTheTelevision",
    "VideoPlayerTest#unattendedEpisodesWaitForAnAnswer",
    "VideoPlayerTest#seekingShowsThePicture",
    "VideoPlayerTest#leavingThePlayerKeepsTheVideoInAWindow",
  ],
  tv: [
    "PersonalFeaturesTest#homeRowsAreChosen",
    "PersonalFeaturesTest#theInboxAndComingUpOpen",
    "VideoPlayerTest#aPhoneControlsTheVideo",
    "VideoPlayerTest#unattendedEpisodesWaitForAnAnswer",
    "VideoPlayerTest#seekingShowsThePicture",
  ],
};
const companions = {
  "VideoPlayerTest#aPhoneControlsTheVideo": actAsPhone,
  "VideoPlayerTest#aVideoMovesFromTheTelevision": actAsTelevision,
};

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_APP_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
const methods = process.env.NATIVE_APP_TESTS?.split(",") ?? cases[flavor];
assert(process.env.ANDROID_HOME);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
async function command(args, timeout = 180000) {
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
const { api, close, database, origin, schema } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-installed-app", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const errors = [];
async function instrument(method, connection) {
  const running = new AbortController();
  const accompanied = Promise.allSettled([
    companions[method]?.({ api, database, schema }, running.signal),
  ]);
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
      `net.foxytail.media.${method}`,
      "-e",
      "serverUrl",
      connection,
      `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
    ],
    600000,
  );
  running.abort();
  await writeFile(path.join(directory, `${flavor}-${method.replace("#", "-")}.log`), output);
  const failures = (await accompanied)
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason);
  if (!/OK \(1 test\)/.test(output)) failures.push(new Error(output));
  if (failures.length) throw new AggregateError(failures, `${method} failed`);
}
try {
  await mkdir(directory, { recursive: true });
  const series = async () =>
    (await api("/api/v1/series")).items.find(
      (entry) => entry.title === "Synthetic Series" && entry.availableCount === 4,
    );
  for (let attempt = 0; attempt < 120 && !(await series()); attempt++)
    await new Promise((resolve) => setTimeout(resolve, 1000));
  const { id: seriesId } = (await series()) ?? {};
  assert(seriesId, "The test series was not scanned");
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ])
    await command(["install", "-r", path.resolve(file)], 600000);
  await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  await command(["shell", "am", "start", "-W", "-n", `${id}/net.foxytail.media.MainActivity`]);
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  const connection =
    flavor === "phone"
      ? (await api("/api/v1/device-invitations", "POST")).invitationUri
      : origin.origin;
  for (const method of methods) {
    await api(`/api/v1/series/${seriesId}/state`, "PUT", { watched: false });
    if (method === "PersonalFeaturesTest#newsReachesThePhone")
      await database.query(
        `INSERT INTO ${schema}.notifications(id,profile_id,kind,series_id,episodes) SELECT gen_random_uuid(),id,'new_episode',$1,'[{"season":1,"number":3,"title":"Third"}]' FROM ${schema}.profiles`,
        [seriesId],
      );
    try {
      await instrument(method, connection);
      console.log(`passed: ${flavor} ${method}`);
    } catch (error) {
      console.log(`failed: ${flavor} ${method}`);
      errors.push(error);
    }
  }
} catch (error) {
  errors.push(error);
} finally {
  const cleanup = await Promise.allSettled([
    command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, flavor)]),
    command(["shell", "am", "force-stop", id]),
    close(),
  ]);
  errors.push(...cleanup.filter((result) => result.status === "rejected").map((r) => r.reason));
}
if (errors.length) throw new AggregateError(errors, "Installed app checks failed");
