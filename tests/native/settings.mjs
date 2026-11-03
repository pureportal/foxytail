import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_SETTINGS_FLAVOR;
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const methods = [
  "enrollmentChangesRequireConsentAndKeepHistory",
  "deviceConsentAndRevocationUseTheNativeControls",
  "changingThePinLocksBeforeRestoringProtectedAccess",
  "profileCreationAndSwitchingApplyChildRestrictions",
];
const selected = process.env.NATIVE_SETTINGS_METHODS?.split(",") ?? methods;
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
process.env.NATIVE_TEST_ADMINISTRATION = "true";
const { api, close, database, origin, schema, password, resetProtectedPin } =
  await import("./start.mjs");
const directory = path.resolve("test-results", "native-settings", schema);
const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const artifacts = {};
const results = [];
const scopes = [];
try {
  await mkdir(directory, { recursive: true });
  await mkdir(path.join(directory, flavor), { recursive: true });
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
  for (const application of [id, `${id}.test`]) {
    assert.equal(
      (await command(["shell", "cmd", "package", "compile", "-m", "speed", application])).trim(),
      "Success",
    );
  }
  for (const method of methods.filter((method) => selected.includes(method))) {
    await command(["shell", "am", "force-stop", id]);
    assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
    await command(["shell", "run-as", id, "mkdir", "-p", "files"]);
    const additional = [];
    let challenge;
    let revoked;
    if (method === "enrollmentChangesRequireConsentAndKeepHistory") {
      challenge = await api("/api/v1/auth/device/start", "POST", {
        device_name: "Native policy pending television",
      });
      additional.push("-e", "pendingName", "Native policy pending television");
    }
    if (method === "deviceConsentAndRevocationUseTheNativeControls") {
      revoked = await api("/api/v1/auth/device/start", "POST", {
        device_name: "Native revocation target",
      });
      await api("/api/v1/auth/device/approve", "POST", { user_code: revoked.user_code });
      revoked = await api("/api/v1/auth/device/poll", "POST", { device_code: revoked.device_code });
      assert.equal(revoked.status, "approved");
      challenge = await api("/api/v1/auth/device/start", "POST", {
        device_name: "Native approval television",
      });
      additional.push("-e", "approvalCode", challenge.user_code);
    }
    if (method === "changingThePinLocksBeforeRestoringProtectedAccess") {
      const child = spawn(
        adb,
        ["-s", serial, "shell", "run-as", id, "tee", "files/settings-test-input.json"],
        {
          windowsHide: true,
          stdio: ["pipe", "ignore", "pipe"],
        },
      );
      const completed = once(child, "exit");
      child.stdin.end(JSON.stringify({ password, pin: randomBytes(8).toString("hex") }));
      const [code] = await completed;
      assert.equal(code, 0, "Could not deliver the private settings fixture");
    }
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
        `net.foxytail.media.SettingsTest#${method}`,
        "-e",
        "serverUrl",
        origin.origin,
        "-e",
        "serverId",
        descriptor.server_id,
        ...additional,
        `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
      ],
      240000,
    );
    process.stdout.write(output);
    await writeFile(path.join(directory, `${method}.log`), output);
    const diagnostics = await Promise.allSettled([
      command(["pull", `/sdcard/Android/data/${id}/files`, path.join(directory, flavor, method)]),
    ]);
    if (diagnostics[0].status === "rejected")
      await writeFile(
        path.join(directory, `${method}-diagnostics-error.json`),
        JSON.stringify(
          {
            code: diagnostics[0].reason.code,
            stderr: diagnostics[0].reason.stderr,
          },
          null,
          2,
        ) + "\n",
      );
    assert.match(output, /OK \(1 test\)/);
    assert.doesNotMatch(
      output,
      /FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/,
    );
    assert.equal(
      diagnostics[0].status,
      "fulfilled",
      "Installed checks passed but diagnostics could not be collected",
    );
    if (method === "enrollmentChangesRequireConsentAndKeepHistory") {
      const policy = await api("/api/v1/server/pairing-policy");
      assert.equal(policy.enabled, true);
      assert.equal(policy.approvers.mode, "all");
      const history = await api("/api/v1/server/pairing-history");
      const entries = history.items.filter(
        (entry) => entry.device_name === "Native policy pending television",
      );
      assert.deepEqual(
        entries.map((entry) => entry.event),
        ["cancelled", "started"],
      );
      assert(!JSON.stringify(history).includes(challenge.device_code));
      assert(!JSON.stringify(history).includes(challenge.user_code));
      scopes.push({
        method,
        policy,
        events: entries.map((entry) => entry.event),
        secretsAbsent: true,
      });
    }
    if (method === "deviceConsentAndRevocationUseTheNativeControls") {
      const issued = await api("/api/v1/auth/device/poll", "POST", {
        device_code: challenge.device_code,
      });
      assert.equal(issued.status, "approved");
      const identity = await api("/api/v1/auth/me", "GET", undefined, issued.access_token);
      assert.equal(identity.admin, false);
      assert.equal(identity.unlocked, false);
      const { rows } = await database.query(
        `SELECT revoked FROM ${schema}.sessions WHERE token_hash=$1`,
        [createHash("sha256").update(revoked.access_token).digest("hex")],
      );
      assert.equal(rows.length, 1);
      assert.equal(rows[0].revoked, true);
      scopes.push({
        method,
        administration: identity.admin,
        unlocked: identity.unlocked,
        revocationPersisted: true,
      });
    }
    await resetProtectedPin();
    results.push(method);
    await writeFile(
      path.join(directory, "progress.json"),
      JSON.stringify(
        {
          recordedAt: new Date().toISOString(),
          schema,
          flavor,
          androidUser,
          artifacts,
          results,
          scopes,
        },
        null,
        2,
      ) + "\n",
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
        scopes,
        fingerprint: (await command(["shell", "getprop", "ro.build.fingerprint"])).trim(),
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  try {
    await command(["shell", "run-as", id, "rm", "-f", "files/settings-test-input.json"]);
    await command(["shell", "am", "force-stop", id]);
  } finally {
    await close();
  }
}
