import { execFile } from "node:child_process";
import { mkdir, rm } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";

if (!process.env.JAVA_HOME || !process.env.ANDROID_HOME)
  throw new Error("Set JAVA_HOME and ANDROID_HOME");
Object.assign(process.env, { NATIVE_TEST_ORIGIN: "https://127.0.0.1:18496" });
const { close, protocolDevice, origin } = await import("./start.mjs");
const protocolRoot = path.resolve("data", "native-protocol");
const folder = path.join(protocolRoot, randomUUID());
if (path.dirname(folder) !== protocolRoot) throw new Error("Invalid native protocol directory");
const execute = promisify(execFile);
try {
  await mkdir(folder, { recursive: true });
  const device = await protocolDevice();
  Object.assign(process.env, {
    FOXYTAIL_NATIVE_TEST_ORIGIN: origin.origin,
    FOXYTAIL_NATIVE_TEST_TOKEN: device.token,
    FOXYTAIL_NATIVE_TEST_PROFILE: device.profile,
    FOXYTAIL_NATIVE_TEST_SESSION: device.session,
    FOXYTAIL_NATIVE_TEST_PERMISSIONS: device.permissionsVersion,
    FOXYTAIL_NATIVE_TEST_PIN: device.pin,
    FOXYTAIL_NATIVE_TEST_MOVIE: device.movie,
    FOXYTAIL_NATIVE_TEST_MUSIC: device.music,
    FOXYTAIL_NATIVE_TEST_MOVIE_WORK: device.movieWork,
    FOXYTAIL_NATIVE_TEST_SENSITIVE: device.sensitive,
    FOXYTAIL_NATIVE_TEST_SERIES: device.series,
    FOXYTAIL_NATIVE_TEST_TRUSTSTORE: path.join(folder, "trust.p12"),
    FOXYTAIL_NATIVE_TEST_TRUST_PASSWORD: randomBytes(24).toString("hex"),
  });
  await execute(
    path.join(
      process.env.JAVA_HOME,
      "bin",
      process.platform === "win32" ? "keytool.exe" : "keytool",
    ),
    [
      "-importcert",
      "-noprompt",
      "-alias",
      "foxytail-test-ca",
      "-file",
      process.env.NATIVE_TEST_TLS_CA,
      "-keystore",
      process.env.FOXYTAIL_NATIVE_TEST_TRUSTSTORE,
      "-storepass:env",
      "FOXYTAIL_NATIVE_TEST_TRUST_PASSWORD",
    ],
    { env: process.env, windowsHide: true },
  );
  const executable =
    process.platform === "win32" ? "cmd.exe" : path.resolve("apps/android/android/gradlew");
  const args =
    process.platform === "win32" ? ["/d", "/c", "apps\\android\\android\\gradlew.bat"] : [];
  const result = await execute(
    executable,
    [
      ...args,
      "-p",
      "apps/android/android",
      "testPhoneDebugUnitTest",
      "testTvDebugUnitTest",
      "--console=plain",
    ],
    { env: process.env, windowsHide: true, timeout: 1200000, maxBuffer: 16 * 1024 * 1024 },
  );
  process.stdout.write(result.stdout);
} finally {
  try {
    await close();
  } finally {
    await rm(folder, { force: true, recursive: true });
  }
}
