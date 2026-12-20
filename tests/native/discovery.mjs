import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import https from "node:https";
import net from "node:net";
import { promisify } from "node:util";
import { expect } from "@playwright/test";
import { config } from "dotenv";

config({ quiet: true });

const serial = process.env.NATIVE_TEST_SERIAL;
const flavor = process.env.NATIVE_DISCOVERY_FLAVOR;
const methods = [
  "discoveredServerWaitsForExplicitConnectAndConsent",
  "forgedDiscoveryIdentityCannotSaveOrPair",
  "conflictingAdvertisementsCannotChooseAnIdentity",
  "cancellationAndBackgroundingStopDiscoveryBeforeAnotherSearch",
];
const selection = process.env.NATIVE_DISCOVERY_TESTS?.split(",") ?? methods;
assert(selection.length > 0 && new Set(selection).size === selection.length);
assert(
  selection.every((method) => methods.includes(method)),
  "Unknown discovery test selection",
);
assert.match(serial ?? "", /^emulator-\d+$/);
assert(["phone", "tv"].includes(flavor));
assert(process.env.ANDROID_HOME);
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
const command = async (args, timeout = 30000) =>
  (
    await execute(adb, ["-s", serial, ...args], {
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    })
  ).stdout;
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
const avd = (await command(["shell", "getprop", "ro.boot.qemu.avd_name"])).trim();
assert.match(avd, /foxytail/i, "Use a dedicated Foxytail emulator");
assert.equal((await command(["shell", "am", "get-current-user"])).trim(), "0");
assert.equal(
  (await command(["shell", "pm", "list", "features"])).includes(
    "feature:android.software.leanback",
  ),
  flavor === "tv",
);
process.env.NATIVE_TEST_CONNECTION_ONLY = "true";
process.env.NATIVE_TEST_AUTO_APPROVE = "false";
const allocation = net.createServer();
allocation.listen(0, "127.0.0.1");
await once(allocation, "listening");
const selectedOrigin = new URL(process.env.NATIVE_TEST_ORIGIN ?? "https://10.0.2.2");
assert(
  selectedOrigin.protocol === "https:" &&
    selectedOrigin.pathname === "/" &&
    !selectedOrigin.username &&
    !selectedOrigin.password &&
    !selectedOrigin.search &&
    !selectedOrigin.hash,
);
selectedOrigin.port = String(allocation.address().port);
await new Promise((resolve, reject) =>
  allocation.close((error) => (error ? reject(error) : resolve())),
);
process.env.NATIVE_TEST_ORIGIN = selectedOrigin.origin;
const { api, close, database, schema, origin, observeApiRequests } = await import("./start.mjs");
const directory = path.resolve("test-results/native-discovery", schema);
const application = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
const outcomes = [];
const hashes = {};
const requests = [];
const removers = [];
const errors = [];
let active;
let failure;
let alias;
let aliasOrigin;
let unsafeAliasRequest = false;
async function marker(name) {
  try {
    return (await command(["shell", "run-as", application, "cat", `files/${name}`])).trim();
  } catch (error) {
    if (String(error.stderr).includes("No such file")) return null;
    throw error;
  }
}
async function waitForMarker(name) {
  await expect
    .poll(
      async () => {
        const value = await marker(name);
        assert(!active.finished || value !== null, `Instrumentation ended before ${name}`);
        return value !== null;
      },
      { timeout: 45000, intervals: [100] },
    )
    .toBe(true);
  return marker(name);
}
try {
  await mkdir(directory, { recursive: true });
  const ca = await readFile(process.env.NATIVE_TEST_TLS_CA);
  alias = https.createServer(
    {
      ca,
      cert: await readFile(process.env.NATIVE_TEST_TLS_CERT),
      key: await readFile(process.env.NATIVE_TEST_TLS_KEY),
    },
    (request, response) => {
      if (
        request.method !== "GET" ||
        request.url !== "/.well-known/media-platform" ||
        request.headers.authorization
      ) {
        unsafeAliasRequest = true;
        response.writeHead(403).end();
        return;
      }
      const upstream = https.request(
        {
          hostname: "127.0.0.1",
          port: origin.port,
          path: request.url,
          method: "GET",
          ca,
          headers: { ...request.headers, host: origin.host },
        },
        (remote) => {
          response.writeHead(remote.statusCode, remote.headers);
          remote.pipe(response);
        },
      );
      upstream.on("error", () => {
        if (!response.headersSent) response.writeHead(502);
        response.end();
      });
      upstream.setTimeout(10000, () => upstream.destroy(new Error("Discovery alias timed out")));
      response.on("close", () => upstream.destroy());
      upstream.end();
    },
  );
  alias.listen(0, "127.0.0.1");
  await once(alias, "listening");
  aliasOrigin = new URL(origin.origin);
  aliasOrigin.port = String(alias.address().port);
  await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
  await command(["shell", "wm", "dismiss-keyguard"]);
  for (const file of [
    `apps/android/android/app/build/outputs/apk/${flavor}/debug/app-${flavor}-debug.apk`,
    `apps/android/android/app/build/outputs/apk/androidTest/${flavor}/debug/app-${flavor}-debug-androidTest.apk`,
  ]) {
    hashes[file] = createHash("sha256")
      .update(await readFile(file))
      .digest("hex");
    await command(["install", "-r", path.resolve(file)], 60000);
  }
  const descriptor = await api("/.well-known/media-platform");
  for (const pathname of ["/.well-known/media-platform", "/api/v1/auth/device/start"])
    removers.push(
      observeApiRequests(pathname, (request) =>
        requests.push({ method: request.method, pathname, status: request.status }),
      ),
    );
  for (const method of selection) {
    await command(["shell", "am", "force-stop", application]);
    assert.equal((await command(["shell", "pm", "clear", application])).trim(), "Success");
    requests.length = 0;
    const baseline = Number(
      (await database.query(`SELECT count(*) FROM ${schema}.sessions WHERE device`)).rows[0].count,
    );
    const start = performance.now();
    const run = { method, finished: false, pending: null };
    active = run;
    run.pending = command(
      [
        "shell",
        "am",
        "instrument",
        "-w",
        "-r",
        "-e",
        "class",
        `net.foxytail.media.ServerDiscoveryTest#${method}`,
        "-e",
        "serverUrl",
        method.startsWith("forged") || method.startsWith("conflicting")
          ? aliasOrigin.origin
          : origin.origin,
        "-e",
        "serverId",
        descriptor.server_id,
        `${application}.test/androidx.test.runner.AndroidJUnitRunner`,
      ],
      120000,
    )
      .then(
        (output) => ({ output }),
        (error) => ({ output: error.stdout ?? "", error }),
      )
      .finally(() => {
        run.finished = true;
      });
    if (method.startsWith("discoveredServer")) {
      await waitForMarker("discovery-prepared");
      await waitForMarker("discovery-selected");
      assert.deepEqual(requests, [], "Selecting a discovery hint must not contact the candidate");
      await command(["shell", "run-as", application, "touch", "files/discovery-connect"]);
      const review = JSON.parse(await waitForMarker("discovery-review.json"));
      await api("/api/v1/device-pairings/approve", "POST", {
        user_code: review.userCode,
        administration: false,
      });
      await command(["shell", "run-as", application, "touch", "files/discovery-approved"]);
    }
    const result = await run.pending;
    await writeFile(path.join(directory, `${method}.log`), result.output);
    if (result.error) throw result.error;
    assert.match(result.output, /OK \(1 test\)/);
    let sessionVerified = false;
    if (method.startsWith("discoveredServer")) {
      const record = JSON.parse(await marker("discovery-connected.json"));
      const session = (
        await database.query(
          `SELECT token_hash,administration,unlocked_until,revoked FROM ${schema}.sessions WHERE id=$1`,
          [record.sessionId],
        )
      ).rows[0];
      assert.deepEqual(session, {
        token_hash: record.credentialSha256,
        administration: false,
        unlocked_until: null,
        revoked: false,
      });
      assert.equal(
        requests.filter(
          (request) =>
            request.pathname.endsWith("/start") &&
            request.method === "POST" &&
            request.status === 200,
        ).length,
        1,
      );
      sessionVerified = true;
    } else {
      assert.equal(requests.filter((request) => request.pathname.endsWith("/start")).length, 0);
      if (method.startsWith("cancellation") || method.startsWith("conflicting"))
        assert.deepEqual(requests, []);
    }
    const count = Number(
      (await database.query(`SELECT count(*) FROM ${schema}.sessions WHERE device`)).rows[0].count,
    );
    assert.equal(count, baseline + (sessionVerified ? 1 : 0));
    outcomes.push({
      method,
      elapsedMilliseconds: performance.now() - start,
      sessionVerified,
      requests: [...requests],
    });
    active = null;
  }
  assert.equal(unsafeAliasRequest, false);
} catch (error) {
  failure = error;
} finally {
  for (const remove of removers) remove();
  if (failure) {
    try {
      const screenshot = await execute(adb, ["-s", serial, "exec-out", "screencap", "-p"], {
        windowsHide: true,
        timeout: 15000,
        encoding: "buffer",
        maxBuffer: 8 * 1024 * 1024,
      });
      await writeFile(path.join(directory, "failure.png"), screenshot.stdout);
    } catch (error) {
      errors.push(error);
    }
  }
  for (const cleanup of [
    () => command(["shell", "am", "force-stop", application]),
    async () => {
      if (active)
        await writeFile(
          path.join(directory, `${active.method}.log`),
          (await active.pending).output,
        );
    },
    async () => {
      if (alias) {
        alias.closeAllConnections();
        await new Promise((resolve) => alias.close(resolve));
      }
    },
    close,
  ]) {
    try {
      await cleanup();
    } catch (error) {
      errors.push(error);
    }
  }
}
await writeFile(
  path.join(directory, "result.json"),
  JSON.stringify(
    {
      recordedAt: new Date().toISOString(),
      avd,
      flavor,
      selection,
      hashes,
      outcomes,
      passed: !failure && errors.length === 0,
      failedMethod: failure ? active?.method : undefined,
      realAndroidNsdRegistration: true,
      suppliedPostgresAndRedis: true,
      certificateVerificationUnchanged: true,
      qualifiesPhysicalOrCrossLanDiscovery: false,
    },
    null,
    2,
  ) + "\n",
);
if (failure || errors.length)
  throw new AggregateError(
    [...(failure ? [failure] : []), ...errors],
    "Installed discovery verification failed",
  );
console.log(`Installed ${flavor} discovery checks passed: ${directory}`);
