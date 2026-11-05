#!/usr/bin/env node
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const semver = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const usage = `Usage:
  pnpm version:bump <patch|minor|major|x.y.z> [--dry-run]
  pnpm version:bump check

Examples:
  pnpm version:patch
  pnpm version:bump 1.2.0 --dry-run
`;

const jsonFiles = [
  "package.json",
  "apps/web/package.json",
  "apps/android/package.json",
  "apps/windows/package.json",
  "apps/windows/src-tauri/tauri.conf.json",
  "packages/api-generator/package.json",
  "packages/contracts/package.json",
  "packages/design/package.json",
  "packages/features/package.json",
  "packages/playback-contract/package.json",
  "packages/sdk/package.json",
];
const crateFiles = [
  "crates/server/Cargo.toml",
  "crates/discovery/Cargo.toml",
  "crates/downloader/Cargo.toml",
  "apps/windows/src-tauri/Cargo.toml",
];
const lockFiles = {
  "Cargo.lock": ["media-server", "foxytail-discovery", "foxytail-downloader"],
  "apps/windows/src-tauri/Cargo.lock": ["foxytail-windows", "foxytail-discovery"],
};

const args = process.argv.slice(2).filter((argument) => argument !== "--");
const dryRun = args.includes("--dry-run");
const requested = args.find((argument) => !argument.startsWith("-"));
const unknown = args.filter((argument) => argument.startsWith("-") && argument !== "--dry-run");
if (!requested || unknown.length) {
  console.error(usage);
  process.exit(1);
}

const current = JSON.parse(await readFile(resolve(root, "package.json"), "utf8")).version;
const check = requested === "check";
const next = check ? current : nextVersion(current, requested);
if (!check && next === current) fail(`Version is already ${current}.`);

const updates = [];
for (const path of jsonFiles) {
  const content = await readFile(resolve(root, path), "utf8");
  const found = JSON.parse(content).version;
  if (found !== current) fail(`${path} is at ${found}, expected ${current}.`);
  updates.push([path, content.replace(/("version"\s*:\s*")[^"]+(")/, `$1${next}$2`)]);
}
for (const path of crateFiles) {
  const content = await readFile(resolve(root, path), "utf8");
  const pattern = /^(version = ")([^"]+)(")$/m;
  const found = content.match(pattern)?.[2];
  if (found !== current) fail(`${path} is at ${found}, expected ${current}.`);
  updates.push([path, content.replace(pattern, `$1${next}$3`)]);
}
for (const [path, crates] of Object.entries(lockFiles)) {
  let content = await readFile(resolve(root, path), "utf8");
  for (const crate of crates) {
    const pattern = new RegExp(
      `(\\[\\[package\\]\\]\\r?\\nname = "${crate}"\\r?\\nversion = ")([^"]+)(")`,
    );
    const found = content.match(pattern)?.[2];
    if (found === undefined) continue;
    if (found !== current) fail(`${path} lists ${crate} ${found}, expected ${current}.`);
    content = content.replace(pattern, `$1${next}$3`);
  }
  updates.push([path, content]);
}

if (check) {
  console.log(current);
  process.exit(0);
}
if (dryRun) {
  console.log(`Dry run: ${current} -> ${next}`);
  for (const [path] of updates) console.log(`- ${path}`);
  process.exit(0);
}
for (const [path, content] of updates) await writeFile(resolve(root, path), content, "utf8");
console.log(`Updated version: ${current} -> ${next}`);

function nextVersion(version, change) {
  const match = semver.exec(version);
  if (!match) fail(`package.json has an invalid version: ${version}`);
  const [major, minor, patch] = match.slice(1).map(Number);
  if (change === "major") return `${major + 1}.0.0`;
  if (change === "minor") return `${major}.${minor + 1}.0`;
  if (change === "patch") return `${major}.${minor}.${patch + 1}`;
  if (!semver.test(change)) fail(`Expected patch, minor, major or x.y.z, received ${change}.`);
  return change;
}

function fail(message) {
  console.error(message);
  process.exit(1);
}
