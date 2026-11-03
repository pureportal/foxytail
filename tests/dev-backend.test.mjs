import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { copyFile, mkdtemp, mkdir, rename, rm, writeFile, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { backendFingerprint } from "../scripts/backend-inputs.mjs";

const execute = promisify(execFile);
const root = dirname(dirname(fileURLToPath(import.meta.url)));
const script = join(root, "scripts/dev-backend.mjs");
const source = `use std::{env, fs, process, thread, time::Duration};
fn main() {
    let mode = env::args().nth(1).unwrap();
    if mode == "child" {
        loop { thread::sleep(Duration::from_secs(1)); }
    }
    let child = process::Command::new(env::current_exe().unwrap()).arg("child").spawn().unwrap();
    let value = fs::read_to_string(".env").unwrap_or_default();
    println!("FIXTURE {} one {} {} {}", mode, value.trim(), process::id(), child.id());
    loop { thread::sleep(Duration::from_secs(1)); }
}
`;

test("backend input fingerprints ignore timestamps and track source contents, additions and removals", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "foxytail-inputs-test-"));
  t.after(() => rm(directory, { recursive: true, force: true }));
  await mkdir(join(directory, "crates/server/src"), { recursive: true });
  const file = join(directory, "crates/server/src/main.rs");
  await writeFile(file, source);
  const initial = await backendFingerprint(directory);
  await utimes(file, new Date(), new Date());
  await writeFile(file, source);
  assert.equal(await backendFingerprint(directory), initial);
  await writeFile(file, source.replace("one", "two"));
  assert.notEqual(await backendFingerprint(directory), initial);
  await writeFile(file, source);
  await writeFile(join(directory, ".env"), "changed");
  assert.notEqual(await backendFingerprint(directory), initial);
  await rm(join(directory, ".env"));
  assert.equal(await backendFingerprint(directory), initial);
  await rm(file);
  assert.notEqual(await backendFingerprint(directory), initial);
});

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    if (error.code !== "ESRCH") throw error;
    return false;
  }
}

async function waitFor(predicate, description, output = () => "") {
  const deadline = Date.now() + 30_000;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await delay(50);
  }
  assert.fail(`Timed out waiting for ${description}\n${output()}`);
}

test(
  "backend watchers preserve running processes during locked or failed staging and recover from changes",
  { timeout: 120_000 },
  async (t) => {
    const directory = await mkdtemp(join(tmpdir(), "foxytail-dev-test-"));
    const sessions = [];
    t.after(async () => {
      for (const session of sessions) {
        if (session.process.exitCode === null && session.process.signalCode === null) {
          session.process.send("stop");
          await session.closed;
        }
      }
      await rm(directory, { recursive: true, force: true });
    });
    for (const path of [
      "crates/server/src",
      "crates/server/migrations",
      "vendor/sqlx-postgres",
      ".cargo",
    ]) {
      await mkdir(join(directory, path), { recursive: true });
    }
    await writeFile(
      join(directory, "Cargo.toml"),
      '[workspace]\nmembers = ["crates/server"]\nresolver = "3"\n',
    );
    await copyFile(join(root, "rust-toolchain.toml"), join(directory, "rust-toolchain.toml"));
    await writeFile(
      join(directory, "crates/server/Cargo.toml"),
      '[package]\nname = "media-server"\nversion = "0.1.0"\nedition = "2024"\n',
    );
    await writeFile(join(directory, "crates/server/src/main.rs"), source);
    await writeFile(join(directory, ".env"), "initial");
    const environment = { ...process.env, CARGO_TARGET_DIR: join(directory, "target") };
    await execute("cargo", ["generate-lockfile", "--offline"], {
      cwd: directory,
      env: environment,
      windowsHide: true,
    });
    const preload = join(directory, "signals.mjs");
    await writeFile(
      preload,
      `import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { basename } from "node:path";
const copyFile = fs.promises.copyFile;
const mkdtemp = fs.promises.mkdtemp;
const rm = fs.promises.rm;
fs.promises.copyFile = async (...args) => {
  if (fs.existsSync(".artifact-error")) {
    const code = fs.readFileSync(".artifact-error", "utf8");
    throw Object.assign(new Error(code), { code });
  }
  return copyFile(...args);
};
fs.promises.mkdtemp = async (...args) => {
  if (fs.existsSync(".staging-error"))
    throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" });
  return mkdtemp(...args);
};
fs.promises.rm = async (...args) => {
  if (fs.existsSync(".cleanup-error") && basename(args[0]).startsWith("build-"))
    throw Object.assign(new Error("EPERM"), { code: "EPERM" });
  return rm(...args);
};
syncBuiltinESMExports();
process.on("message", () => process.emit("SIGINT"));
`,
    );
    await writeFile(join(directory, ".artifact-error"), "EBUSY");

    for (const mode of ["serve", "worker"]) {
      const child = spawn(
        process.execPath,
        ["--import", pathToFileURL(preload).href, script, mode],
        {
          cwd: directory,
          env: environment,
          stdio: ["ignore", "pipe", "pipe", "ipc"],
          windowsHide: true,
        },
      );
      const session = { process: child, records: [], output: "", closed: undefined };
      session.closed = new Promise((resolve, reject) => {
        child.once("error", reject);
        child.once("close", (code) => resolve(code));
      });
      for (const stream of [child.stdout, child.stderr]) {
        createInterface({ input: stream }).on("line", (line) => {
          session.output += `${line}\n`;
          const record = /^FIXTURE (serve|worker) (one|two) (\w+) (\d+) (\d+)$/.exec(line);
          if (record)
            session.records.push({
              mode: record[1],
              version: record[2],
              value: record[3],
              pid: Number(record[4]),
              childPid: Number(record[5]),
            });
        });
      }
      sessions.push(session);
    }

    const output = () => sessions.map((session) => session.output).join("\n");
    async function waitForStarts(count, version, value) {
      await waitFor(
        () => sessions.every((session) => session.records.length >= count),
        `${count} starts per backend`,
        output,
      );
      for (const session of sessions) {
        const latest = session.records.at(-1);
        assert.equal(latest.version, version, output());
        assert.equal(latest.value, value, output());
        assert(isRunning(latest.pid));
        assert(isRunning(latest.childPid));
        for (const previous of session.records.slice(0, -1)) {
          await waitFor(
            () => {
              const currentPids = new Set(
                sessions.flatMap(({ records }) => [records.at(-1).pid, records.at(-1).childPid]),
              );
              return [previous.pid, previous.childPid].every(
                (pid) => currentPids.has(pid) || !isRunning(pid),
              );
            },
            "previous process trees to stop",
            output,
          );
        }
      }
    }

    await waitFor(
      () => sessions.every((session) => session.output.includes("Build output is locked")),
      "initial artifact locks",
      output,
    );
    assert(
      sessions.every((session) => session.records.length === 0),
      output(),
    );
    await rm(join(directory, ".artifact-error"));
    await waitForStarts(1, "one", "initial");

    await writeFile(join(directory, "crates/server/src/main.rs"), source);
    await utimes(join(directory, ".env"), new Date(), new Date());
    await delay(1000);
    for (const session of sessions) {
      assert.equal(
        session.records.length,
        1,
        "Unchanged input contents must not restart the backend",
      );
      assert.equal((session.output.match(/Building media-server/g) ?? []).length, 1);
    }

    const beforeLockedReload = sessions.map((session) => session.output.length);
    await writeFile(join(directory, ".artifact-error"), "ETXTBSY");
    await writeFile(join(directory, ".env.next"), "updated");
    await rename(join(directory, ".env.next"), join(directory, ".env"));
    await waitFor(
      () =>
        sessions.every((session, index) =>
          session.output.slice(beforeLockedReload[index]).includes("Build output is locked"),
        ),
      "reload artifact locks",
      output,
    );
    for (const session of sessions) {
      assert.equal(session.records.length, 1, output());
      assert(isRunning(session.records[0].pid));
      assert(isRunning(session.records[0].childPid));
    }
    await rm(join(directory, ".artifact-error"));
    await waitForStarts(2, "one", "updated");

    await writeFile(
      join(directory, "crates/server/src/main.rs"),
      source.replace("{} one {}", "{} two {}"),
    );
    await waitForStarts(3, "two", "updated");

    await writeFile(join(directory, "crates/server/migrations/0001_fixture.sql"), "SELECT 1;\n");
    await waitForStarts(4, "two", "updated");

    const beforeFailure = sessions.map((session) => ({
      pid: session.records.at(-1).pid,
      outputLength: session.output.length,
    }));
    await writeFile(join(directory, "crates/server/src/main.rs"), "invalid Rust source");
    await waitFor(
      () =>
        sessions.every((session, index) =>
          session.output
            .slice(beforeFailure[index].outputLength)
            .includes("Build failed. Waiting for changes."),
        ),
      "both builds to fail",
      output,
    );
    for (const [index, session] of sessions.entries()) {
      assert.equal(session.records.at(-1).pid, beforeFailure[index].pid);
      assert(isRunning(beforeFailure[index].pid));
    }
    await writeFile(join(directory, "crates/server/src/main.rs"), source);
    await waitForStarts(5, "one", "updated");

    await writeFile(join(directory, ".cargo/config.toml"), "[build]\njobs = 2\n");
    await waitForStarts(6, "one", "updated");

    await writeFile(join(directory, "vendor/sqlx-postgres/fixture.rs"), "pub struct Changed;\n");
    await waitForStarts(7, "one", "updated");

    const beforeCopyFailure = sessions.map((session) => session.output.length);
    await writeFile(join(directory, ".artifact-error"), "ENOSPC");
    await writeFile(join(directory, ".env"), "full");
    await waitFor(
      () =>
        sessions.every((session, index) =>
          session.output.slice(beforeCopyFailure[index]).includes("Could not prepare executable"),
        ),
      "permanent staging failures",
      output,
    );
    for (const session of sessions) {
      assert.equal(session.records.length, 7, output());
      assert(isRunning(session.records.at(-1).pid));
      assert(isRunning(session.records.at(-1).childPid));
    }
    await rm(join(directory, ".artifact-error"));
    await writeFile(join(directory, ".env"), "recovered");
    await waitForStarts(8, "one", "recovered");

    const beforeDirectoryFailure = sessions.map((session) => session.output.length);
    await writeFile(join(directory, ".staging-error"), "ENOSPC");
    await writeFile(join(directory, ".env"), "fulltemp");
    await waitFor(
      () =>
        sessions.every((session, index) =>
          session.output
            .slice(beforeDirectoryFailure[index])
            .includes("Could not prepare executable"),
        ),
      "staging directory creation failures",
      output,
    );
    for (const session of sessions) {
      assert.equal(session.records.length, 8, output());
      assert(isRunning(session.records.at(-1).pid));
      assert(isRunning(session.records.at(-1).childPid));
    }
    await rm(join(directory, ".staging-error"));

    const beforeReplacement = sessions.map((session) => session.output.length);
    await writeFile(join(directory, ".artifact-error"), "EBUSY");
    await writeFile(join(directory, ".env"), "latest");
    await waitFor(
      () =>
        sessions.every((session, index) =>
          session.output.slice(beforeReplacement[index]).includes("Build output is locked"),
        ),
      "locked builds before replacement",
      output,
    );
    await writeFile(join(directory, ".cleanup-error"), "EPERM");
    await writeFile(
      join(directory, "crates/server/src/main.rs"),
      source.replace("{} one {}", "{} two {}"),
    );
    await waitFor(
      () =>
        sessions.every(
          (session, index) =>
            session.output.slice(beforeReplacement[index]).split("Build output is locked").length >=
            3,
        ),
      "new builds to replace locked builds",
      output,
    );
    assert(
      sessions.every((session, index) =>
        session.output.slice(beforeReplacement[index]).includes("Could not remove build"),
      ),
      output(),
    );
    assert(
      sessions.every((session) => session.records.length === 8),
      output(),
    );
    await rm(join(directory, ".artifact-error"));
    await rm(join(directory, ".cleanup-error"));
    await waitForStarts(9, "two", "latest");

    const beforeShutdown = sessions.map((session) => session.output.length);
    await writeFile(join(directory, ".artifact-error"), "EBUSY");
    await writeFile(join(directory, ".env"), "stopping");
    await waitFor(
      () =>
        sessions.every((session, index) =>
          session.output.slice(beforeShutdown[index]).includes("Build output is locked"),
        ),
      "artifact locks during shutdown",
      output,
    );
    for (const session of sessions) session.process.send("stop");
    assert.deepEqual(
      await Promise.all(sessions.map((session) => session.closed)),
      [0, 0],
      output(),
    );
    for (const session of sessions) {
      assert.equal(session.records.length, 9, output());
      const latest = session.records.at(-1);
      await waitFor(
        () => !isRunning(latest.pid) && !isRunning(latest.childPid),
        "shutdown to stop process trees",
        output,
      );
      assert(!session.output.includes("Process exited"), session.output);
    }
  },
);
