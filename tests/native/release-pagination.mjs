import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { paginatedNewznabFixture } from "../fixtures/paginated-newznab.ts";
import { androidShellArgument } from "./arguments.mjs";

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
assert.equal(
  (await command(["shell", "pm", "list", "features"])).includes(
    "feature:android.software.leanback",
  ),
  flavor === "tv",
);
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { api, close, origin, schema } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-release-pagination", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const title = "Native pagination album";
const artifacts = {};
let indexer;
let failure;
try {
  await mkdir(directory, { recursive: true });
  indexer = await paginatedNewznabFixture(title);
  await api("/api/v1/integrations", "POST", {
    kind: "newznab",
    name: "Native paged indexer",
    base_url: indexer.url,
    secret: indexer.secret,
  });
  const request = await api("/api/v1/requests", "POST", { title, kind: "music" });
  assert.equal(request.status, "monitoring");
  const descriptor = await api("/.well-known/media-platform");
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ]) {
    artifacts[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)]);
  }
  await command(["shell", "am", "force-stop", id]);
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
  await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  let output = "";
  let executionError;
  try {
    for (const method of [
      "providerContinuationUsesEveryStoredOffset",
      "storedPagesPreserveSelectionAndReopen",
    ]) {
      const result = await command(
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
          `net.foxytail.media.ReleasePaginationTest#${method}`,
          "-e",
          "serverUrl",
          origin.origin,
          "-e",
          "serverId",
          descriptor.server_id,
          "-e",
          "requestId",
          request.id,
          "-e",
          "requestTitle",
          title,
          `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
        ],
        360000,
      );
      output += result;
      assert.match(result, /OK \(1 test\)/);
    }
  } catch (error) {
    executionError = error;
    output += error.stdout ?? "";
    await writeFile(
      path.join(directory, "execution-error.json"),
      JSON.stringify({ code: error.code, killed: error.killed, signal: error.signal }, null, 2) +
        "\n",
    );
  }
  process.stdout.write(output);
  await writeFile(path.join(directory, "instrumentation.log"), output);
  const stats = indexer.stats();
  await writeFile(path.join(directory, "indexer.json"), JSON.stringify(stats, null, 2) + "\n");
  const diagnostics = await Promise.allSettled([
    command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, flavor)]),
  ]);
  if (executionError) throw executionError;
  assert.doesNotMatch(
    output,
    /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
  );
  assert.deepEqual(stats, { offsets: [0, 100, 200, 300, 400, 500, 600], errors: [] });
  assert.equal(
    diagnostics[0].status,
    "fulfilled",
    "Native checks passed but diagnostics could not be collected",
  );
  const progress = JSON.parse(
    await readFile(path.join(directory, flavor, "release-pagination-progress.json"), "utf8"),
  );
  assert.equal(progress.step, "Native release pagination verified");
  assert.equal(progress.pages.length, 16);
  assert(progress.pages.every((page) => page.mountedRows > 0 && page.mountedRows <= 50));
  const stored = await api(`/api/v1/requests/${request.id}/releases`);
  assert.equal(stored.search.loaded, 607);
  assert.equal(stored.search.next_offset, null);
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        flavor,
        androidUser,
        artifacts,
        provider: stats,
        storedRows: stored.search.loaded,
        pages: progress.pages,
        remotePaging: flavor === "tv",
        installed: true,
        signedReleaseQualified: false,
      },
      null,
      2,
    ) + "\n",
  );
} catch (error) {
  failure = error;
} finally {
  const cleanup = await Promise.allSettled([
    command(["shell", "am", "force-stop", id]),
    close(),
    ...(indexer ? [indexer.close()] : []),
  ]);
  const errors = cleanup
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason);
  if (errors.length)
    failure = new AggregateError(
      [...(failure ? [failure] : []), ...errors],
      "Native release pagination or cleanup failed",
    );
}
if (failure) throw failure;
console.log(`${flavor} installed release pagination verified.`);
