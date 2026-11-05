import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve, dirname } from "node:path";

test("Windows release signing binds both installers to their version and public key", async () => {
  const directory = await mkdtemp(join(tmpdir(), "foxytail-updater-test-"));
  const require = createRequire(resolve("apps/windows/package.json"));
  const cli = require.resolve("@tauri-apps/cli/tauri.js");
  const options = { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] };
  try {
    const key = join(directory, "signing.key");
    execFileSync(
      process.execPath,
      [cli, "signer", "generate", "--ci", "-p", "test", "-w", key],
      options,
    );
    const publicKey = (await readFile(`${key}.pub`, "utf8")).trim();
    const env = {
      ...process.env,
      TAURI_SIGNING_PRIVATE_KEY: `${(await readFile(key, "utf8")).trim()}\n`,
      TAURI_SIGNING_PRIVATE_KEY_PASSWORD: "test",
      FOXYTAIL_UPDATER_PUBLIC_KEY: `${publicKey}\n`,
    };
    for (const extension of ["-setup.exe", ".msi"])
      await writeFile(
        join(directory, `foxytail-0.9.0-windows-x64${extension}`),
        "installer fixture",
      );
    execFileSync(process.execPath, ["scripts/sign-windows-updates.mjs", directory, "0.9.0"], {
      ...options,
      env,
    });
    for (const extension of ["-setup.exe", ".msi"]) {
      const signature = await readFile(
        join(directory, `foxytail-0.9.0-windows-x64${extension}.sig`),
        "utf8",
      );
      assert.match(Buffer.from(signature, "base64").toString("utf8"), /version:0\.9\.0/);
    }
    assert.throws(
      () =>
        execFileSync(process.execPath, ["scripts/sign-windows-updates.mjs", directory, "0.9.0"], {
          ...options,
          env: { ...env, FOXYTAIL_UPDATER_PUBLIC_KEY: "invalid" },
        }),
      /public key does not match/,
    );
  } finally {
    assert.equal(dirname(resolve(directory)), resolve(tmpdir()));
    await rm(directory, { recursive: true, force: true });
  }
});
