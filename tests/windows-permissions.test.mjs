import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import test from "node:test";

const root = path.resolve(import.meta.dirname, "..");
const tauri = path.join(root, "apps/windows/src-tauri");

function sources(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const location = path.join(directory, entry.name);
    if (entry.isDirectory()) return sources(location);
    return /\.tsx?$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [location] : [];
  });
}

test("every native command the Windows client calls is granted to the main window", () => {
  const invoked = new Set(
    sources(path.join(root, "apps/web/src")).flatMap((file) =>
      [...readFileSync(file, "utf8").matchAll(/\binvoke(?:<[^>]*>)?\(\s*"([a-z_]+)"/g)].map(
        (match) => match[1],
      ),
    ),
  );
  const granted = new Set(
    JSON.parse(readFileSync(path.join(tauri, "capabilities/main.json"), "utf8")).permissions,
  );
  const allowed = new Set(
    readdirSync(path.join(tauri, "permissions")).flatMap((file) =>
      readFileSync(path.join(tauri, "permissions", file), "utf8")
        .split("[[permission]]")
        .flatMap((block) => {
          const identifier = block.match(/identifier = "([^"]+)"/)?.[1];
          const commands = block.match(/commands\.allow = \[([^\]]*)\]/)?.[1];
          if (!identifier || !commands || !granted.has(identifier)) return [];
          return [...commands.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
        }),
    ),
  );
  assert.ok(invoked.size > 0);
  assert.deepEqual([...invoked].filter((command) => !allowed.has(command)).sort(), []);
});
