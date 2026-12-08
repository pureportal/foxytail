import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const client = fileURLToPath(new URL("../apps/windows/", import.meta.url));
const require = createRequire(new URL("../apps/windows/package.json", import.meta.url));
const publicKey = process.env.FOXYTAIL_UPDATER_PUBLIC_KEY?.trim();
if (!publicKey)
  throw new Error("Set FOXYTAIL_UPDATER_PUBLIC_KEY before building Windows releases.");
const privateKey = process.env.TAURI_SIGNING_PRIVATE_KEY?.trim();
if (!privateKey) throw new Error("Set TAURI_SIGNING_PRIVATE_KEY before building Windows releases.");
if (!existsSync(new URL("../THIRD_PARTY_NOTICES.md", import.meta.url)))
  throw new Error("Generate THIRD_PARTY_NOTICES.md before building Windows releases.");
const msstore = process.argv.includes("--msstore");
const config = {
  plugins: { updater: { pubkey: publicKey } },
  bundle: { resources: { "../../../THIRD_PARTY_NOTICES.md": "THIRD_PARTY_NOTICES.md" } },
  ...(msstore && { build: { beforeBuildCommand: "pnpm --filter @foxytail/web build:msstore" } }),
};
execFileSync(
  process.execPath,
  [
    require.resolve("@tauri-apps/cli/tauri.js"),
    "build",
    ...process.argv.slice(2).filter((argument) => argument !== "--msstore"),
    "--config",
    JSON.stringify(config),
  ],
  {
    cwd: client,
    env: {
      ...process.env,
      FOXYTAIL_UPDATER_PUBLIC_KEY: publicKey,
      TAURI_SIGNING_PRIVATE_KEY: privateKey,
    },
    windowsHide: true,
    stdio: "inherit",
  },
);
