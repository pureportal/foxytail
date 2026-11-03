import { spawn } from "node:child_process";
import { existsSync, watch } from "node:fs";
import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { backendDirectories, backendFingerprint, backendRootFiles } from "./backend-inputs.mjs";

const [mode, ...args] = process.argv.slice(2);
if (mode !== "serve" && mode !== "worker") {
  console.error("Usage: node scripts/dev-backend.mjs <serve|worker> [arguments]");
  process.exit(1);
}

const root = process.cwd();
const windows = process.platform === "win32";
const runtimeDirectory = await mkdtemp(join(tmpdir(), `foxytail-${mode}-`));
const watchers = [];
let fingerprint;
let checking = Promise.resolve();
let build;
let runtime;
let building = false;
let dirty = false;
let stopping = false;
let debounce;

function launch(command, arguments_, stdio = "inherit") {
  const child = spawn(command, arguments_, {
    cwd: root,
    stdio,
    detached: !windows,
    windowsHide: true,
  });
  const closed = new Promise((resolve) => {
    child.once("error", (error) => {
      console.error(`[${mode}] ${error.message}`);
      resolve(1);
    });
    child.once("close", (code) => resolve(code ?? 1));
  });
  return { child, closed };
}

async function stop(managed) {
  if (!managed?.child.pid) return;
  if (windows) {
    const killer = spawn("taskkill", ["/PID", String(managed.child.pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    await new Promise((resolve, reject) => {
      killer.once("error", reject);
      killer.once("close", (code) => {
        if (code === 0 || managed.child.exitCode !== null || managed.child.signalCode !== null) {
          resolve();
        } else {
          reject(new Error(`Could not stop process tree ${managed.child.pid} (${code})`));
        }
      });
    });
  } else {
    try {
      process.kill(-managed.child.pid, "SIGKILL");
    } catch (error) {
      if (error.code !== "ESRCH") throw error;
    }
  }
  await managed.closed;
}

async function shutdown(code) {
  if (stopping) return;
  stopping = true;
  clearTimeout(debounce);
  for (const watcher of watchers) watcher.close();
  try {
    await Promise.all([stop(build), stop(runtime)]);
    await rm(runtimeDirectory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (error) {
    console.error(`[${mode}] ${error.message}`);
    code = 1;
  }
  process.exit(code);
}

function fail(error) {
  console.error(`[${mode}] ${error.message}`);
  void shutdown(1);
}

async function stageExecutable(executable) {
  let directory;
  let waiting = false;
  let retryDelay = 50;
  try {
    directory = await mkdtemp(join(runtimeDirectory, "build-"));
    const destination = join(directory, `media-server${windows ? ".exe" : ""}`);
    while (!dirty && !stopping) {
      try {
        await copyFile(executable, destination);
        return { directory, executable: destination };
      } catch (error) {
        if (
          !["EBUSY", "ETXTBSY"].includes(error.code) &&
          !(windows && ["EACCES", "EPERM"].includes(error.code))
        )
          throw error;
        if (!waiting) {
          console.error(`[${mode}] Build output is locked. Waiting for it to become available.`);
          waiting = true;
        }
        await delay(retryDelay);
        retryDelay = Math.min(retryDelay * 2, 500);
      }
    }
  } catch (error) {
    console.error(`[${mode}] Could not prepare executable: ${error.message}. Waiting for changes.`);
  }
  if (directory) await removeBuild(directory);
}

async function removeBuild(directory) {
  try {
    await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
  } catch (error) {
    console.error(`[${mode}] Could not remove build: ${error.message}`);
  }
}

async function rebuild() {
  if (building || stopping) return;
  building = true;
  try {
    do {
      dirty = false;
      console.log(`[${mode}] Building media-server...`);
      build = launch(
        "cargo",
        [
          "build",
          "--locked",
          "-p",
          "media-server",
          "--bin",
          "media-server",
          "--message-format=json-render-diagnostics",
        ],
        ["ignore", "pipe", "inherit"],
      );
      let executable;
      for await (const line of createInterface({ input: build.child.stdout })) {
        const message = JSON.parse(line);
        if (message.reason === "compiler-artifact" && message.target.name === "media-server") {
          executable = message.executable;
        }
      }
      const code = await build.closed;
      build = undefined;
      if (stopping) return;
      if (code !== 0 || !executable) {
        console.error(`[${mode}] Build failed. Waiting for changes.`);
        continue;
      }
      if (dirty) continue;
      const staged = await stageExecutable(executable);
      if (!staged) continue;
      if (dirty || stopping) {
        await removeBuild(staged.directory);
        continue;
      }
      const previous = runtime;
      runtime = undefined;
      await stop(previous);
      if (stopping) return;
      console.log(`[${mode}] Starting media-server ${mode}.`);
      const running = {
        ...launch(staged.executable, [mode, ...args]),
        directory: staged.directory,
      };
      runtime = running;
      if (previous) {
        void removeBuild(previous.directory);
      }
      void running.closed.then((exitCode) => {
        if (runtime !== running || stopping) return;
        runtime = undefined;
        console.error(`[${mode}] Process exited (${exitCode}). Waiting for changes.`);
      });
    } while (dirty && !stopping);
  } finally {
    building = false;
  }
}

function changed() {
  if (stopping) return;
  clearTimeout(debounce);
  debounce = setTimeout(() => {
    checking = checking
      .then(async () => {
        if (stopping) return;
        const current = await backendFingerprint(root);
        if (current === fingerprint) return;
        fingerprint = current;
        dirty = true;
        void rebuild().catch(fail);
      })
      .catch(fail);
  }, 250);
}

process.once("SIGINT", () => void shutdown(0));
process.once("SIGTERM", () => void shutdown(0));

try {
  fingerprint = await backendFingerprint(root);
  watchers.push(
    watch(root, (_, filename) => {
      if (filename === null || backendRootFiles.has(String(filename))) changed();
    }),
  );
  for (const directory of backendDirectories) {
    if (directory === ".cargo" && !existsSync(join(root, directory))) continue;
    watchers.push(watch(join(root, directory), { recursive: true }, changed));
  }
  for (const watcher of watchers) watcher.on("error", fail);
  console.log(`[${mode}] Watching Rust sources, migrations, Cargo configuration, and .env.`);
  await rebuild();
} catch (error) {
  fail(error);
}
