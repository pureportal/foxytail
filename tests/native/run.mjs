import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { androidShellArgument } from "./arguments.mjs";
import { connectionArguments } from "./connection.mjs";

const serial = process.env.NATIVE_TEST_SERIAL;
if (!serial || !/^emulator-\d+$/.test(serial))
  throw new Error("NATIVE_TEST_SERIAL must select an isolated Android emulator");
if (!process.env.ANDROID_HOME) throw new Error("Missing ANDROID_HOME");
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
async function command(args) {
  const remote =
    args[0] === "shell" ? ["shell", args.slice(1).map(androidShellArgument).join(" ")] : args;
  const pending = execute(adb, ["-s", serial, ...remote], {
    timeout: args.some((argument) => argument.startsWith("net.foxytail.media.MusicBrowsingTest"))
      ? 900000
      : 360000,
    maxBuffer: 4 * 1024 * 1024,
    windowsHide: true,
  });
  if (args[0] === "shell" && args[1] === "am" && args[2] === "instrument") {
    let buffer = "";
    pending.child.stdout.on("data", (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines)
        if (line.startsWith("INSTRUMENTATION_STATUS: foxytail_phase="))
          process.stdout.write(line + "\n");
    });
  }
  const result = await pending;
  return result.stdout;
}
if ((await command(["shell", "getprop", "sys.boot_completed"])).trim() !== "1")
  throw new Error("The selected emulator has not completed startup");
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "wm", "dismiss-keyguard"]);
const flavors = (process.env.NATIVE_MUSIC_FLAVORS ?? "phone,tv").split(",");
if (!flavors.length || flavors.some((flavor) => !["phone", "tv"].includes(flavor)))
  throw new Error("Invalid native music flavors");
const browsingOnly = process.env.NATIVE_MUSIC_BROWSING_ONLY === "true";
const playbackCases = [
  "MusicBackgroundTest",
  "MusicSleepBackgroundTest",
  "MusicLyricsControlsTest",
  "MusicRenewalTest",
];
const selectedPlaybackCase = process.env.NATIVE_MUSIC_PLAYBACK_CASE;
if (
  selectedPlaybackCase &&
  ((!playbackCases.includes(selectedPlaybackCase) && selectedPlaybackCase !== "all") ||
    browsingOnly ||
    process.env.NATIVE_MUSIC_BROWSING_CASE)
)
  throw new Error("Invalid native music playback case");
const browsingCases = [
  "actualPlaylistTracksKeepNativeRowsWindowedAndLeaveTheQueueEmpty",
  "actualAlbumPagesKeepNativeRowsWindowed",
  "actualArtistPagesKeepNativeRowsWindowed",
  "actualTrackPagesKeepNativeRowsWindowed",
  "actualPlaylistsKeepNativeRowsWindowed",
];
const selectedBrowsingCase = process.env.NATIVE_MUSIC_BROWSING_CASE;
if (selectedBrowsingCase && !browsingCases.includes(selectedBrowsingCase))
  throw new Error("Invalid native music browsing case");
const { api, close, origin, prepareMusicBrowsing, schema, database } = await import("./start.mjs");
const results = [];
const artifacts = {};
const output = path.resolve("test-results", "native-music", schema);
await mkdir(output, { recursive: true });
async function instrument(flavor, test) {
  const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
  const started = performance.now();
  const result = await command([
    "shell",
    "am",
    "instrument",
    "-w",
    "-r",
    "-e",
    "class",
    `net.foxytail.media.${test}`,
    ...(await connectionArguments(flavor, api, origin)),
    `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
  ]);
  process.stdout.write(result);
  await writeFile(path.join(output, `${flavor}-${test}.log`), result);
  if (
    !/OK \(1 test\)/.test(result) ||
    /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/.test(result)
  ) {
    const captures = [
      ["shell", "logcat", "-d", "-t", "1000"],
      ["pull", `/sdcard/Android/data/${id}/files`, path.join(output, `${flavor}-${test}`)],
      ["shell", "ip", "route"],
      ["shell", "cmd", "wifi", "status"],
    ];
    for (const [index, args] of captures.entries()) {
      try {
        await writeFile(
          path.join(output, `${flavor}-${test}-capture-${index}.log`),
          await command(args),
        );
      } catch (error) {
        await writeFile(path.join(output, `${flavor}-${test}-capture-${index}.log`), String(error));
      }
    }
    throw new Error(`${flavor} ${test} verification failed`);
  }
  let liveMusicSessions;
  const cleanupDeadline = performance.now() + 10000;
  do {
    const result = await database.query(
      `SELECT count(*)::integer AS live FROM "${schema}".playback_sessions p JOIN "${schema}".media_files f ON f.id=p.file_id JOIN "${schema}".items i ON i.id=f.item_id WHERE i.kind='music' AND NOT p.cancelled AND p.expires_at>now()`,
    );
    liveMusicSessions = result.rows[0].live;
    if (liveMusicSessions === 0) break;
    await new Promise((resolve) => setTimeout(resolve, 100));
  } while (performance.now() < cleanupDeadline);
  if (liveMusicSessions !== 0) {
    const sessions = await database.query(
      `SELECT p.id,p.session_id,p.file_id,p.expires_at,f.item_id,i.title FROM "${schema}".playback_sessions p JOIN "${schema}".media_files f ON f.id=p.file_id JOIN "${schema}".items i ON i.id=f.item_id WHERE i.kind='music' AND NOT p.cancelled AND p.expires_at>now()`,
    );
    await writeFile(
      path.join(output, `${flavor}-${test}-live-sessions.json`),
      JSON.stringify(sessions.rows, null, 2) + "\n",
    );
    throw new Error(`${flavor} ${test} left live music sessions`);
  }
  results.push({
    flavor,
    test,
    elapsedMillis: Math.round(performance.now() - started),
    liveMusicSessionsAfterCleanup: liveMusicSessions,
    phases: [...result.matchAll(/INSTRUMENTATION_STATUS: foxytail_phase=([^\r\n]+)/g)].map(
      (match) => match[1],
    ),
  });
}
try {
  for (const flavor of flavors) {
    const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
    const apks = path.resolve("apps/android/android/app/build/outputs/apk");
    for (const file of [
      path.join(apks, flavor, "debug", `app-${flavor}-debug.apk`),
      path.join(apks, "androidTest", flavor, "debug", `app-${flavor}-debug-androidTest.apk`),
    ])
      artifacts[path.relative(process.cwd(), file).replaceAll(path.sep, "/")] = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
    process.stdout.write(`Installing ${flavor} test client\n`);
    await command(["install", "-r", path.join(apks, flavor, "debug", `app-${flavor}-debug.apk`)]);
    await command([
      "install",
      "-r",
      path.join(apks, "androidTest", flavor, "debug", `app-${flavor}-debug-androidTest.apk`),
    ]);
    const cleared = await command(["shell", "pm", "clear", id]);
    if (cleared.trim() !== "Success")
      throw new Error("Native test credentials could not be cleared");
    for (const application of [id, `${id}.test`]) {
      const compiled = await command([
        "shell",
        "cmd",
        "package",
        "compile",
        "-m",
        "speed",
        "-f",
        application,
      ]);
      if (compiled.trim() !== "Success")
        throw new Error("Native test application compilation failed");
    }
    process.stdout.write(
      browsingOnly
        ? `Prepared ${flavor} music browsing client\n`
        : `Verifying ${flavor} ${selectedPlaybackCase && selectedPlaybackCase !== "all" ? selectedPlaybackCase : "music playback controls"}\n`,
    );
    for (const test of browsingOnly
      ? []
      : selectedPlaybackCase && selectedPlaybackCase !== "all"
        ? [selectedPlaybackCase]
        : playbackCases) {
      await instrument(flavor, test);
    }
  }
  if (!selectedPlaybackCase) {
    await prepareMusicBrowsing({
      includePlaylists:
        !selectedBrowsingCase ||
        selectedBrowsingCase ===
          "actualPlaylistTracksKeepNativeRowsWindowedAndLeaveTheQueueEmpty" ||
        selectedBrowsingCase === "actualPlaylistsKeepNativeRowsWindowed",
    });
    for (const flavor of flavors) {
      for (const method of selectedBrowsingCase ? [selectedBrowsingCase] : browsingCases)
        await instrument(flavor, `MusicBrowsingTest#${method}`);
    }
  }
  const evidence =
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        scope:
          selectedPlaybackCase === "all"
            ? "playback"
            : selectedPlaybackCase
              ? "selected-playback"
              : browsingOnly
                ? "browsing"
                : "full",
        schema,
        selectedBrowsingCase: selectedBrowsingCase ?? null,
        selectedPlaybackCase: selectedPlaybackCase ?? null,
        trustedTls: true,
        device: {
          serial,
          api: (await command(["shell", "getprop", "ro.build.version.sdk"])).trim(),
        },
        artifacts,
        results,
        qualifiesPhysicalPlayback: false,
        qualifiesTvRemoteInput: false,
      },
      null,
      2,
    ) + "\n";
  await writeFile(path.join(output, "evidence.json"), evidence);
  await writeFile("test-results/native-music.json", evidence);
  process.stdout.write(
    `Installed native music ${selectedPlaybackCase ? "selected playback" : browsingOnly ? "browsing" : "full"} verification passed.\n`,
  );
} finally {
  await close();
}
