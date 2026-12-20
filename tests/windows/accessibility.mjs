import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";

assert.equal(process.platform, "win32");
const rejectionSetting = process.env.WINDOWS_TEST_CERTIFICATE_REJECTION;
assert(rejectionSetting === undefined || ["true", "false"].includes(rejectionSetting));
const rejectCertificate = rejectionSetting === "true";
const directory = path.resolve("test-results/windows-accessibility", randomUUID());
await mkdir(directory, { recursive: true });
console.log(`Windows accessibility artifacts: ${directory}`);
process.env.NATIVE_TEST_ORIGIN = "https://127.0.0.1:18516";
process.env.NATIVE_TEST_BACKEND_PORT = "18117";
process.env.NATIVE_TEST_ADMINISTRATION = "false";
const executable = "apps/windows/src-tauri/target/release/foxytail-windows.exe";
const hash = async (file) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
const executableHash = await hash(executable);
const { api, database, schema, origin, close } = await import("../native/start.mjs");
let child;
let done = false;
let failure;
let windowsSession;
let approved = false;
const phases = [];
try {
  const descriptor = await api("/.well-known/media-platform");
  child = spawn(
    "powershell.exe",
    [
      "-NoProfile",
      "-File",
      "tests/windows/accessibility.ps1",
      "-Origin",
      origin.origin,
      "-ServerId",
      descriptor.server_id,
      "-ArtifactDirectory",
      directory,
      ...(rejectCertificate ? ["-RejectCertificate"] : []),
    ],
    { windowsHide: true, stdio: "inherit", env: process.env },
  );
  const exited = once(child, "exit");
  child.once("exit", () => {
    done = true;
  });
  const monitor = (async () => {
    const acknowledged = new Set();
    while (!done) {
      if (!rejectCertificate && !approved) {
        const pending = await database.query(
          `SELECT user_code FROM "${schema}".pairing WHERE device_name='Windows' AND status='pending' AND expires_at>clock_timestamp()`,
        );
        assert(pending.rows.length <= 1);
        if (pending.rows[0]) {
          await api("/api/v1/device-pairings/approve", "POST", {
            user_code: pending.rows[0].user_code,
            administration: false,
          });
          approved = true;
        }
      }
      const phase = await readFile(path.join(directory, "phase.txt"), "utf8").then(
        (value) => value.replace(/^\uFEFF/, "").trim(),
        (error) => {
          if (error.code === "ENOENT") return null;
          throw error;
        },
      );
      if (phase && !acknowledged.has(phase)) {
        const sessions = await database.query(
          `SELECT id,revoked,unlocked_until,expires_at>clock_timestamp() live FROM "${schema}".sessions WHERE device AND device_name='Windows'`,
        );
        if (phase === "certificate-rejected" && rejectCertificate) {
          assert.equal(sessions.rows.length, 0);
          const pairing = await database.query(
            `SELECT count(*)::int count FROM "${schema}".pairing WHERE device_name='Windows'`,
          );
          assert.equal(pairing.rows[0].count, 0);
        } else if (phase === "paired" && !rejectCertificate) {
          assert.equal(sessions.rows.length, 1);
          windowsSession = sessions.rows[0].id;
          assert.equal(sessions.rows[0].revoked, false);
          await database.query(
            `UPDATE "${schema}".sessions SET unlocked_until=clock_timestamp()+interval '5 minutes' WHERE id=$1`,
            [windowsSession],
          );
        } else if (phase === "reconnected") {
          assert.equal(sessions.rows.length, 1);
          assert.equal(sessions.rows[0].id, windowsSession);
          assert.equal(sessions.rows[0].revoked, false);
          assert.equal(sessions.rows[0].unlocked_until, null);
        } else if (phase === "signed-out" || phase === "new-pairing") {
          assert.equal(
            sessions.rows.filter((session) => !session.revoked && session.live).length,
            0,
          );
          if (phase === "new-pairing") {
            const pending = await database.query(
              `SELECT count(*)::int count FROM "${schema}".pairing WHERE device_name='Windows' AND status='pending'`,
            );
            assert.equal(pending.rows[0].count, 1);
          }
        } else throw new Error("Unexpected Windows verification phase");
        phases.push(phase);
        acknowledged.add(phase);
        await writeFile(path.join(directory, `${phase}.ack`), "verified\n");
      }
      await delay(100);
    }
  })().catch((error) => {
    failure = error;
  });
  const [code] = await exited;
  await monitor;
  if (failure) throw failure;
  assert.equal(code, 0, "Packaged Windows accessibility checks failed");
  assert.deepEqual(
    phases,
    rejectCertificate
      ? ["certificate-rejected"]
      : ["paired", "reconnected", "signed-out", "new-pairing"],
  );
  assert.equal(await hash(executable), executableHash);
  await writeFile(
    path.join(directory, "server-verification.json"),
    JSON.stringify(
      {
        schema,
        phases,
        executableSha256: executableHash,
        realPostgreSqlAndRedis: true,
        trustedHttps: true,
        clientCertificateRejected: rejectCertificate,
        hostApprovalAdministration: false,
        qualifiesInstallerOrPlayback: false,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  done = true;
  await close();
}
