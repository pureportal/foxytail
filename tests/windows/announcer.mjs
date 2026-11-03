import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createWriteStream } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { expect } from "@playwright/test";

export async function startAnnouncer(origin, directory) {
  const executable = path.resolve("target/debug/media-server.exe");
  const executableSha256 = createHash("sha256")
    .update(await readFile(executable))
    .digest("hex");
  const output = createWriteStream(path.join(directory, "announcer.log"));
  const child = spawn(
    executable,
    [
      "announce",
      "--origin",
      origin,
      "--address",
      "127.0.0.1",
      "--ca",
      path.resolve(process.env.NATIVE_TEST_TLS_CA),
    ],
    {
      windowsHide: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: process.env,
    },
  );
  let failure;
  let messages = "";
  const exited = new Promise((resolve) => child.once("close", resolve));
  child.on("error", (error) => {
    failure = error;
  });
  output.on("error", (error) => {
    failure = error;
  });
  child.stdout.on("data", (chunk) => {
    messages = (messages + chunk.toString()).slice(-65536);
  });
  child.stderr.on("data", (chunk) => {
    messages = (messages + chunk.toString()).slice(-65536);
  });
  child.stdout.pipe(output, { end: false });
  child.stderr.pipe(output, { end: false });
  async function close() {
    if (child.pid && child.exitCode === null && child.signalCode === null) {
      assert(child.kill(), "The owned discovery announcer did not stop");
    }
    await exited;
    await new Promise((resolve) => output.end(resolve));
    if (failure) throw failure;
  }
  try {
    await expect
      .poll(
        () => {
          if (failure) throw failure;
          assert.equal(child.exitCode, null, "The discovery announcer stopped before readiness");
          return messages.includes("LAN discovery enabled");
        },
        { timeout: 15000 },
      )
      .toBe(true);
    return { close, executableSha256 };
  } catch (error) {
    try {
      await close();
    } catch (cleanup) {
      throw new AggregateError([error, cleanup], "Discovery announcer startup and cleanup failed");
    }
    throw error;
  }
}
