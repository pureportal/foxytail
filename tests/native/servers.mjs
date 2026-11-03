import assert from "node:assert/strict";
import { execFile, fork } from "node:child_process";
import { createHash, randomBytes, X509Certificate } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import https from "node:https";
import net from "node:net";
import path from "node:path";
import { promisify } from "node:util";

const serial = process.env.NATIVE_TEST_SERIAL;
if (!serial || !/^emulator-\d+$/.test(serial) || !process.env.ANDROID_HOME)
  throw new Error("Select an isolated Android emulator with NATIVE_TEST_SERIAL and ANDROID_HOME");
const flavors = (process.env.NATIVE_SERVER_FLAVORS ?? "phone,tv").split(",");
if (!flavors.length || flavors.some((flavor) => !["phone", "tv"].includes(flavor)))
  throw new Error("Invalid native server flavors");
const adb = path.join(
  process.env.ANDROID_HOME,
  "platform-tools",
  process.platform === "win32" ? "adb.exe" : "adb",
);
const execute = promisify(execFile);
async function command(args, timeout = 60000) {
  try {
    return (
      await execute(adb, ["-s", serial, ...args], {
        timeout,
        maxBuffer: 4 * 1024 * 1024,
        windowsHide: true,
      })
    ).stdout;
  } catch (error) {
    const failure = new Error("Native server connection device command failed");
    failure.output = typeof error.stdout === "string" ? error.stdout : "";
    throw failure;
  }
}
assert.equal((await command(["shell", "getprop", "sys.boot_completed"])).trim(), "1");
await command(["shell", "input", "keyevent", "KEYCODE_WAKEUP"]);
await command(["shell", "wm", "dismiss-keyguard"]);
const { api, close, database, origin, schema, additionalOrigin, setAvailable } =
  await import("./start.mjs");
const secondarySchema = `e2e_${randomBytes(8).toString("hex")}`;
const directory = path.resolve("test-results", "native-servers", schema);
const results = [];
const artifacts = {};
let secondary;
let exited;
let secondaryEnvironment;
let trustedCa;
let runFailure;
let evidence;
let reversed;
async function freePort() {
  const listener = net.createServer();
  await new Promise((resolve, reject) => {
    listener.once("error", reject);
    listener.listen(0, "127.0.0.1", resolve);
  });
  const port = listener.address().port;
  await new Promise((resolve, reject) =>
    listener.close((error) => (error ? reject(error) : resolve())),
  );
  return port;
}
async function discovery(address) {
  return new Promise((resolve, reject) => {
    const request = https.get(
      {
        hostname: "127.0.0.1",
        port: address.port,
        path: "/.well-known/media-platform",
        ca: trustedCa,
        headers: { Host: address.host },
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
          if (body.length > 65536) request.destroy(new Error("Oversized discovery response"));
        });
        response.on("error", reject);
        response.on("end", () => {
          try {
            assert.equal(response.statusCode, 200);
            resolve(JSON.parse(body));
          } catch (error) {
            reject(error);
          }
        });
      },
    );
    request.setTimeout(10000, () => request.destroy(new Error("Discovery timed out")));
    request.on("error", reject);
  });
}
try {
  trustedCa = await readFile(process.env.NATIVE_TEST_TLS_CA);
  assert.equal(
    new X509Certificate(await readFile(process.env.NATIVE_TEST_TLS_CERT)).checkHost("localhost"),
    undefined,
    "The native TLS test certificate must not cover localhost",
  );
  await mkdir(directory, { recursive: true });
  const reversePort = (await command(["reverse", "tcp:0", `tcp:${origin.port || "443"}`])).trim();
  assert.match(reversePort, /^\d{1,5}$/);
  assert(Number(reversePort) > 0 && Number(reversePort) <= 65535);
  reversed = `tcp:${reversePort}`;
  const invalidTlsUrl = `https://localhost:${reversePort}`;
  const alias = await additionalOrigin();
  const secondaryOrigin = new URL(origin);
  secondaryOrigin.port = String(await freePort());
  const backendPort = await freePort();
  assert.notEqual(String(backendPort), secondaryOrigin.port);
  secondaryEnvironment = {
    ...process.env,
    NATIVE_TEST_SCHEMA: secondarySchema,
    NATIVE_TEST_ORIGIN: secondaryOrigin.origin,
    NATIVE_TEST_BACKEND_PORT: String(backendPort),
  };
  const output = createWriteStream(path.join(directory, "secondary.log"));
  secondary = fork(path.resolve("tests/native/secondary.mjs"), [], {
    env: secondaryEnvironment,
    stdio: ["ignore", "pipe", "pipe", "ipc"],
    windowsHide: true,
  });
  secondary.stdout.pipe(output, { end: false });
  secondary.stderr.pipe(output, { end: false });
  exited = new Promise((resolve) =>
    secondary.once("exit", (code) => {
      output.end();
      resolve(code);
    }),
  );
  let readyTimer;
  try {
    await new Promise((resolve, reject) => {
      readyTimer = setTimeout(
        () => reject(new Error("Secondary native server did not become ready")),
        120000,
      );
      secondary.once("error", () => reject(new Error("Secondary native server could not start")));
      secondary.once("exit", () =>
        reject(new Error("Secondary native server stopped before readiness")),
      );
      secondary.once("message", (message) => {
        if (
          message?.ready === true &&
          message.schema === secondarySchema &&
          message.origin === secondaryOrigin.origin
        )
          resolve();
        else reject(new Error("Invalid secondary native server readiness"));
      });
    });
  } finally {
    clearTimeout(readyTimer);
  }
  const primaryIdentity = await api("/.well-known/media-platform");
  const secondaryIdentity = await discovery(secondaryOrigin);
  assert.notEqual(primaryIdentity.server_id, secondaryIdentity.server_id);
  for (const flavor of flavors) {
    const id = `net.foxytail.media${flavor === "tv" ? ".tv" : ""}`;
    const apks = path.resolve("apps/android/android/app/build/outputs/apk");
    for (const file of [
      path.join(apks, flavor, "debug", `app-${flavor}-debug.apk`),
      path.join(apks, "androidTest", flavor, "debug", `app-${flavor}-debug-androidTest.apk`),
    ]) {
      artifacts[path.relative(process.cwd(), file).replaceAll(path.sep, "/")] = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      await command(["install", "-r", file]);
    }
    assert.equal((await command(["shell", "pm", "clear", id])).trim(), "Success");
    for (const application of [id, `${id}.test`])
      assert.equal(
        (
          await command(["shell", "cmd", "package", "compile", "-m", "speed", "-f", application])
        ).trim(),
        "Success",
      );
    for (const method of [
      "pairedAddressesAndIdentitiesKeepTheirCredentialsSeparated",
      "anOfflineChooserRetainsAddressesAndReconnectsWithoutPairingAgain",
      "forgettingOneServerRemovesItsAddressesWithoutRemovingAnotherServer",
      "corruptSavedAddressesRequireAnExplicitReset",
    ]) {
      await command(["shell", "am", "force-stop", id]);
      const started = performance.now();
      const pending = command(
        [
          "shell",
          "am",
          "instrument",
          "-w",
          "-r",
          "-e",
          "class",
          `net.foxytail.media.ServerConnectionsTest#${method}`,
          "-e",
          "serverUrl",
          origin.origin,
          "-e",
          "aliasUrl",
          alias.origin,
          "-e",
          "secondaryUrl",
          secondaryOrigin.origin,
          "-e",
          "primaryId",
          primaryIdentity.server_id,
          "-e",
          "secondaryId",
          secondaryIdentity.server_id,
          "-e",
          "invalidTlsUrl",
          invalidTlsUrl,
          `${id}.test/androidx.test.runner.AndroidJUnitRunner`,
        ],
        300000,
      );
      let finished;
      let failure;
      void pending.then(
        (value) => {
          finished = value;
        },
        (error) => {
          failure = error;
        },
      );
      try {
        if (method.startsWith("anOfflineChooser")) {
          for (const [ready, active, online] of [
            ["servers-offline-ready", "servers-offline-active", false],
            ["servers-online-ready", "servers-online-active", true],
          ]) {
            const deadline = performance.now() + 120000;
            let reached = false;
            while (!reached && performance.now() < deadline) {
              if (failure) throw failure;
              if (finished !== undefined)
                throw new Error("Server connection test ended before its network barrier");
              try {
                reached =
                  (await command(["shell", "run-as", id, "cat", `files/${ready}`])).trim() ===
                  "ready";
              } catch {
                reached = false;
              }
              if (!reached) await new Promise((resolve) => setTimeout(resolve, 500));
            }
            assert(reached, "Server connection test did not reach its network barrier");
            setAvailable(online);
            await command(["shell", "run-as", id, "touch", `files/${active}`]);
          }
        }
        const result = await pending;
        process.stdout.write(result);
        await writeFile(path.join(directory, `${flavor}-${method}.log`), result);
        assert(
          /OK \(1 test\)/.test(result) &&
            !/FAILURES!!!|Process crashed|shortMsg=|INSTRUMENTATION_STATUS_CODE: -[23]/.test(
              result,
            ),
          "Native server connection assertions failed",
        );
        for (const expected of [
          [schema, 2],
          [secondarySchema, 1],
        ]) {
          const devices = await database.query(
            `SELECT count(*)::int AS count FROM "${expected[0]}".sessions WHERE device`,
          );
          assert.equal(devices.rows[0].count, expected[1] * (flavors.indexOf(flavor) + 1));
        }
        results.push({ flavor, method, elapsedMillis: Math.round(performance.now() - started) });
      } catch (error) {
        await command(["shell", "am", "force-stop", id]);
        const result = await pending.catch(
          (error) => error.output ?? "Instrumentation command failed\n",
        );
        await writeFile(path.join(directory, `${flavor}-${method}.log`), result);
        await command([
          "pull",
          `/sdcard/Android/data/${id}/files`,
          path.join(directory, `${flavor}-${method}`),
        ]);
        throw error;
      } finally {
        setAvailable(true);
      }
    }
  }
  evidence =
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        secondarySchema,
        primaryId: primaryIdentity.server_id,
        secondaryId: secondaryIdentity.server_id,
        trustedTls: true,
        originIsolatedCredentials: true,
        actualCertificateHostnameRejection: true,
        administrationConsent: false,
        artifacts,
        results,
        qualifiesTvRemoteInput: false,
        qualifiesPhysicalNetworkMatrix: false,
      },
      null,
      2,
    ) + "\n";
} catch (error) {
  runFailure = error;
} finally {
  setAvailable(true);
  try {
    if (secondary) {
      if (secondary.connected) secondary.send({ type: "close" });
      const timeout = setTimeout(() => secondary.kill(), 20000);
      let code;
      try {
        code = await exited;
      } finally {
        clearTimeout(timeout);
      }
      if (code !== 0) {
        await execute(
          process.execPath,
          ["--input-type=module", "-e", "import close from './tests/teardown.mjs'; await close();"],
          {
            env: { ...secondaryEnvironment, MEDIA_DB_SCHEMA: secondarySchema },
            windowsHide: true,
            timeout: 60000,
          },
        );
        runFailure = runFailure
          ? new AggregateError([runFailure], "Secondary native server required forced cleanup")
          : new Error("Secondary native server required forced cleanup");
      }
    }
  } catch (error) {
    runFailure = runFailure
      ? new AggregateError([runFailure, error], "Native server cleanup failed")
      : error;
  }
  try {
    if (reversed) await command(["reverse", "--remove", reversed]);
  } catch (error) {
    runFailure = runFailure
      ? new AggregateError([runFailure, error], "Native test reverse mapping cleanup failed")
      : error;
  }
  try {
    await close();
  } catch (error) {
    runFailure = runFailure
      ? new AggregateError([runFailure, error], "Native server cleanup failed")
      : error;
  }
}
if (runFailure) throw runFailure;
await writeFile(path.join(directory, "evidence.json"), evidence);
await writeFile("test-results/native-servers.json", evidence);
process.stdout.write("Installed native server connection verification passed.\n");
