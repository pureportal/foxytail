import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const [directory, version] = process.argv.slice(2);
if (!directory || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version ?? ""))
  throw new Error("Provide the release directory and stable version.");
if (!process.env.TAURI_SIGNING_PRIVATE_KEY || !process.env.FOXYTAIL_UPDATER_PUBLIC_KEY)
  throw new Error(
    "Set TAURI_SIGNING_PRIVATE_KEY and FOXYTAIL_UPDATER_PUBLIC_KEY for Windows updates.",
  );
const require = createRequire(resolve("apps/windows/package.json"));
const signer = require.resolve("@tauri-apps/cli/tauri.js");
for (const extension of ["-setup.exe", ".msi"]) {
  const name = `foxytail-${version}-windows-x64${extension}`;
  const file = resolve(directory, name);
  execFileSync(process.execPath, [signer, "signer", "sign", "--app-version", version, file], {
    windowsHide: true,
    env: {
      ...process.env,
      TAURI_SIGNING_PRIVATE_KEY: process.env.TAURI_SIGNING_PRIVATE_KEY.trim(),
    },
    stdio: ["ignore", "ignore", "pipe"],
  });
  const signature = (await readFile(`${file}.sig`, "utf8")).trim();
  const lines = Buffer.from(signature, "base64").toString("utf8").split(/\r?\n/);
  const publicKey = Buffer.from(process.env.FOXYTAIL_UPDATER_PUBLIC_KEY.trim(), "base64")
    .toString("utf8")
    .split(/\r?\n/);
  if (
    !lines[2]?.split("\t").includes(`version:${version}`) ||
    !lines[2]?.split("\t").includes(`file:${name}`)
  )
    throw new Error(`The update signature is not bound to its version and filename: ${name}`);
  const keyId = Buffer.from(publicKey[1] ?? "", "base64").subarray(2, 10);
  const signatureId = Buffer.from(lines[1] ?? "", "base64").subarray(2, 10);
  if (keyId.length !== 8 || !keyId.equals(signatureId))
    throw new Error("The updater public key does not match the signing key.");
}
