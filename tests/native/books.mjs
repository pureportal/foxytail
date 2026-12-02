import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { sectionFolder } from "../support/library-sections.ts";

const serial = process.env.NATIVE_TEST_SERIAL;
const kind = process.env.NATIVE_BOOKS_DEVICE ?? "phone";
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
      timeout: 360000,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { close, origin, schema, api } = await import("./start.mjs");
const { createBookLibrary } = await import("../e2e/support/book-files.ts");
const directory = path.resolve("test-results", "native-books", schema);
const id = `net.foxytail.media${kind === "tv" ? ".tv" : ""}`;
try {
  await mkdir(directory, { recursive: true });
  const folders = await createBookLibrary(
    path.resolve("data", schema, "reading-files"),
    process.env.MEDIA_FFMPEG ?? "ffmpeg",
  );
  const root = path.resolve("data", schema, "reading");
  await cp(folders.books, sectionFolder(root, "book"), { recursive: true });
  await cp(folders.manga, sectionFolder(root, "manga"), { recursive: true });
  const library = await api("/api/v1/libraries", "POST", {
    name: "Reading room",
    roots: [{ folder: root }],
  });
  await api(`/api/v1/libraries/${library.id}/scan`, "POST");
  for (let attempt = 0; attempt < 60; attempt++) {
    if ((await api("/api/v1/books")).items.length === 5) break;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.equal((await api("/api/v1/books")).items.length, 5);
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${kind}/debug/app-${kind}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${kind}/debug/app-${kind}-debug-androidTest.apk`,
  ])
    await command(["install", "-r", path.resolve(file)]);
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  await command(["shell", "wm", "dismiss-keyguard"]);
  const output = await command([
    "shell",
    "am",
    "instrument",
    "-w",
    "-r",
    "-e",
    "class",
    "net.foxytail.media.BooksTest",
    "-e",
    "serverUrl",
    origin.origin,
    `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
  ]);
  process.stdout.write(output);
  await writeFile(path.join(directory, "books.log"), output);
  await command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, kind)]);
  assert.match(output, /OK \(1 test\)/);
  assert.doesNotMatch(output, /FAILURES!!!|Process crashed|shortMsg=/);
} finally {
  await command(["shell", "am", "force-stop", id]);
  await close();
}
