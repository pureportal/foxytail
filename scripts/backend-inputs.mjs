import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";

export const backendRootFiles = new Set([
  "Cargo.toml",
  "Cargo.lock",
  "rust-toolchain.toml",
  ".env",
]);
export const backendDirectories = ["crates/server", "vendor/sqlx-postgres", ".cargo"];

export async function backendFingerprint(root) {
  const paths = [...backendRootFiles];
  for (const directory of backendDirectories) {
    let entries;
    try {
      entries = await readdir(join(root, directory), { recursive: true, withFileTypes: true });
    } catch (error) {
      if (error.code === "ENOENT") continue;
      throw error;
    }
    for (const entry of entries) {
      if (entry.isFile() && [".rs", ".sql", ".toml", ".lock"].includes(extname(entry.name))) {
        paths.push(join(entry.parentPath, entry.name));
      }
    }
  }
  const hash = createHash("sha256");
  for (const path of paths.sort()) {
    try {
      const bytes = await readFile(resolve(root, path));
      hash.update(path).update("\0").update(createHash("sha256").update(bytes).digest());
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  return hash.digest("hex");
}
