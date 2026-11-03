import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_SCOPES_FLAVOR;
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
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { api, close, origin, schema, observeApiRequests } = await import("./start.mjs");
const directory = path.resolve("test-results", "native-request-scopes", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const method = "manualEpisodeAndSeasonScopesPersistWithExplicitNumbering";
const requests = [];
const artifacts = {};
const stopObserving = observeApiRequests("/api/v1/requests", (event) => {
  if (event.method !== "POST") return;
  let input;
  try {
    input = JSON.parse(event.body ?? "{}");
  } catch {
    input = {};
  }
  if (
    [
      "Native season request",
      "Native scoped series",
      "Native scoped season",
      "Native scoped anime",
    ].includes(input.title)
  )
    requests.push({
      title: input.title,
      kind: input.kind,
      scope: input.scope,
      ...(input.episode_numbers ? { episode_numbers: input.episode_numbers } : {}),
      status: event.status,
    });
  else requests.push({ unexpectedPayload: true, status: event.status });
});
let failure;
let cleanupFailures = [];
try {
  await mkdir(path.join(directory, flavor), { recursive: true });
  await api("/api/v1/requests", "POST", {
    title: "Native season request",
    kind: "series",
    scope: { type: "season", season: 4 },
    episode_numbers: [1, 2],
  });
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
  await writeFile(
    path.join(directory, "artifacts.json"),
    JSON.stringify(artifacts, null, 2) + "\n",
  );
  await command(["shell", "am", "force-stop", id]);
  assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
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
        `net.foxytail.media.RequestScopesTest#${method}`,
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
    await writeFile(
      path.join(directory, "execution-error.json"),
      JSON.stringify({ code: error.code, killed: error.killed, signal: error.signal }, null, 2) +
        "\n",
    );
  }
  process.stdout.write(output);
  await writeFile(path.join(directory, `${method}.log`), output);
  await writeFile(path.join(directory, "requests.json"), JSON.stringify(requests, null, 2) + "\n");
  const diagnostics = await Promise.allSettled([
    command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, flavor, method)]),
  ]);
  if (diagnostics[0].status === "rejected")
    await writeFile(
      path.join(directory, "diagnostics-error.json"),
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
  assert.deepEqual(requests, [
    {
      title: "Native season request",
      kind: "series",
      scope: { type: "season", season: 4 },
      episode_numbers: [1, 2],
      status: 200,
    },
    {
      title: "Native scoped series",
      kind: "series",
      scope: { type: "episode", season: 2, episode: 3 },
      status: 200,
    },
    {
      title: "Native scoped season",
      kind: "series",
      scope: { type: "season", season: 0 },
      episode_numbers: [1, 3],
      status: 200,
    },
    {
      title: "Native scoped anime",
      kind: "anime",
      scope: { type: "absolute_episode", episode: 17 },
      status: 200,
    },
  ]);
  assert.equal(
    diagnostics[0].status,
    "fulfilled",
    "Installed checks passed but diagnostics could not be collected",
  );
  await writeFile(
    path.join(directory, "verification.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        flavor,
        androidUser,
        method,
        artifacts,
        realScopesVerified: true,
        seededSeasonScopeDisplayed: true,
        finiteSeasonEpisodesVerified: true,
        ...(flavor === "tv" ? { episodeRemoteNavigationVerified: true } : {}),
      },
      null,
      2,
    ) + "\n",
  );
} catch (error) {
  failure = error;
} finally {
  stopObserving();
  const cleanup = await Promise.allSettled([command(["shell", "am", "force-stop", id]), close()]);
  cleanupFailures = cleanup
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason);
}
if (cleanupFailures.length)
  throw new AggregateError(
    [...(failure ? [failure] : []), ...cleanupFailures],
    "Native scope verification or cleanup failed",
  );
if (failure) throw failure;
console.log(`${flavor} manual request scopes verified with actual created requests.`);
