import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { once } from "node:events";
import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_QUOTA_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const methods = [
  "requestLimitsPersistAndRejectExcessRequests",
  "profilePagesSelectAnotherAccountAndPreserveItsLimit",
  "protectedLimitKeepsAnotherProfileSelected",
];
const selected = process.env.NATIVE_QUOTA_METHODS?.split(",") ?? methods;
assert(
  selected.length &&
    new Set(selected).size === selected.length &&
    selected.every((method) => methods.includes(method)),
);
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
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "input", "keyevent", "KEYCODE_HOME"]);
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { api, close, database, origin, schema, pin, observeApiRequests } =
  await import("./start.mjs");
const directory = path.resolve("test-results", "native-request-quotas", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const artifacts = {};
const results = [];
const requests = [];
const stopObserving = observeApiRequests("/api/v1/requests", (event) => {
  if (event.method !== "POST") return;
  let body;
  try {
    body = JSON.parse(event.body ?? "");
  } catch {
    requests.push({ status: event.status, unexpectedPayload: true });
    return;
  }
  if (
    body?.kind === "movie" &&
    !body.protected &&
    /^Native quota (?:request [12]|excess)$/.test(body.title)
  )
    requests.push({ title: body.title, status: event.status });
  else requests.push({ status: event.status, unexpectedPayload: true });
});
let scenarioFailure;
let cleanupFailures = [];
let privateInputWritten = false;
try {
  await mkdir(path.join(directory, flavor), { recursive: true });
  const descriptor = await api("/.well-known/media-platform");
  const identity = await api("/api/v1/auth/me");
  const account = await api("/api/v1/accounts", "POST", {
    username: "native-quota-account",
    password: randomBytes(24).toString("hex"),
    adult: false,
    admin: false,
  });
  const profiles = await database.query(
    `INSERT INTO "${schema}".profiles(id,account_id,name,adult) SELECT gen_random_uuid(),$1,'Member'||lpad(n::text,4,'0'),false FROM generate_series(0,64) n RETURNING id,name`,
    [account.id],
  );
  const target = profiles.rows.find((profile) => profile.name === "Member0050");
  assert(target);
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ]) {
    artifacts[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)]);
  }
  for (const method of methods.filter((method) => selected.includes(method))) {
    requests.length = 0;
    const route = `/api/v1/profiles/${identity.profile_id}/request-policy`;
    const policy = await api(route);
    await api(route, "PUT", { revision: policy.revision, auto_approve: false, daily_limit: null });
    await command(["shell", "am", "force-stop", id]);
    assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
    if (method === "protectedLimitKeepsAnotherProfileSelected") {
      await command(["shell", "run-as", id, "mkdir", "-p", "files"]);
      const input = spawn(
        adb,
        ["-s", serial, "shell", "run-as", id, "tee", "files/quota-test-input.json"],
        {
          windowsHide: true,
          stdio: ["pipe", "ignore", "pipe"],
        },
      );
      const completed = once(input, "exit");
      input.stdin.end(JSON.stringify({ pin }));
      const [code] = await completed;
      assert.equal(code, 0, "Could not deliver the private quota fixture");
      privateInputWritten = true;
    }
    console.log(`Running ${flavor} request quota case ${method}`);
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
          `net.foxytail.media.RequestQuotasTest#${method}`,
          "-e",
          "serverUrl",
          origin.origin,
          "-e",
          "serverId",
          descriptor.server_id,
          "-e",
          "firstLabel",
          "native-quota-account / Member0000",
          "-e",
          "targetLabel",
          "native-quota-account / Member0050",
          "-e",
          "targetProfile",
          target.id,
          `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
        ],
        240000,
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
    await writeFile(
      path.join(directory, `${method}-requests.json`),
      JSON.stringify(requests, null, 2) + "\n",
    );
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
    if (method === "requestLimitsPersistAndRejectExcessRequests")
      assert.deepEqual(requests, [
        { title: "Native quota request 1", status: 200 },
        { title: "Native quota request 2", status: 200 },
        { title: "Native quota excess", status: 429 },
      ]);
    assert.equal(
      diagnostics[0].status,
      "fulfilled",
      "Installed checks passed but their diagnostics could not be collected",
    );
    results.push(method);
    await writeFile(
      path.join(directory, "progress.json"),
      JSON.stringify({ schema, flavor, androidUser, artifacts, results }, null, 2) + "\n",
    );
  }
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
        ownUsage: await api("/api/v1/requests/quota"),
        targetPolicy: await api(`/api/v1/profiles/${target.id}/request-policy`),
      },
      null,
      2,
    ) + "\n",
  );
} catch (error) {
  scenarioFailure = error;
} finally {
  stopObserving();
  const cleanup = await Promise.allSettled([
    command(["shell", "am", "force-stop", id]),
    close(),
    ...(privateInputWritten
      ? [command(["shell", "run-as", id, "rm", "-f", "files/quota-test-input.json"])]
      : []),
  ]);
  cleanupFailures = cleanup
    .filter((result) => result.status === "rejected")
    .map((result) => result.reason);
}
if (cleanupFailures.length)
  throw new AggregateError(
    [...(scenarioFailure ? [scenarioFailure] : []), ...cleanupFailures],
    "Native request quota checks or cleanup failed",
  );
if (scenarioFailure) throw scenarioFailure;
