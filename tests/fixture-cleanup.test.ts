import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, rm, access, writeFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { config } from "dotenv";
import pg from "pg";
import teardown from "./teardown.mjs";

config({ quiet: true });

for (const brokenJobs of [false, true])
  test(`cleanup ${brokenJobs ? "retains diagnostics after a query error" : "handles a fixture stopped before service logs and process metadata exist"}`, async () => {
    const schema = `e2e_${randomBytes(8).toString("hex")}`;
    const previous = process.env.MEDIA_DB_SCHEMA;
    const data = path.resolve("data", schema);
    const diagnostics = path.resolve("test-results", schema);
    const database = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
      connectionTimeoutMillis: 10000,
    });
    await database.connect();
    try {
      process.env.MEDIA_DB_SCHEMA = schema;
      await mkdir(data, { recursive: true });
      await database.query(`CREATE SCHEMA ${schema}`);
      if (brokenJobs) {
        await database.query(`CREATE TABLE ${schema}.jobs(id uuid)`);
        await assert.rejects(
          teardown(),
          (error) =>
            error instanceof AggregateError &&
            error.errors.length === 1 &&
            error.errors[0].code === "42703",
        );
        await access(data);
      } else {
        await teardown();
        await assert.rejects(access(data), { code: "ENOENT" });
      }
      assert.equal(
        (
          await database.query(
            "SELECT EXISTS(SELECT 1 FROM pg_namespace WHERE nspname=$1) present",
            [schema],
          )
        ).rows[0].present,
        false,
      );
      const result = JSON.parse(await readFile(path.join(diagnostics, "teardown.json"), "utf8"));
      assert.deepEqual(result.missingFiles, [
        "processes.json",
        "serve.log",
        "worker.log",
        "runtime.json",
      ]);
      assert.deepEqual(
        result.missingTables,
        brokenJobs ? ["acquisitions", "playback"] : ["acquisitions", "playback", "jobs"],
      );
      assert.deepEqual(result.failures, brokenJobs ? [{ name: "error", code: "42703" }] : []);
    } finally {
      if (previous === undefined) delete process.env.MEDIA_DB_SCHEMA;
      else process.env.MEDIA_DB_SCHEMA = previous;
      await database.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await database.end();
      await rm(data, { recursive: true, force: true });
    }
  });

test("cleanup preserves an unrelated live process and tolerates exited fixture processes", async () => {
  const schema = `e2e_${randomBytes(8).toString("hex")}`;
  const previous = process.env.MEDIA_DB_SCHEMA;
  const data = path.resolve("data", schema);
  assert(data.startsWith(`${path.resolve("data")}${path.sep}`));
  const database = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 10000,
  });
  await database.connect();
  try {
    process.env.MEDIA_DB_SCHEMA = schema;
    await mkdir(data);
    const missingPid = 2147483647;
    assert.throws(() => process.kill(missingPid, 0), { code: "ESRCH" });
    await writeFile(path.join(data, "processes.json"), JSON.stringify([process.pid, missingPid]));
    const runtime = {
      backendSha256: "a".repeat(64),
      migrations: [{ version: "61", checksum: "b".repeat(96) }],
    };
    await writeFile(path.join(data, "runtime.json"), JSON.stringify(runtime));
    await database.query(`CREATE SCHEMA ${schema}`);
    await teardown();
    assert.equal(process.kill(process.pid, 0), true);
    await assert.rejects(access(data), { code: "ENOENT" });
    const record = JSON.parse(
      await readFile(path.resolve("test-results", schema, "teardown.json"), "utf8"),
    );
    assert.deepEqual(record.missingFiles, ["serve.log", "worker.log"]);
    assert.deepEqual(record.failures, []);
    assert.deepEqual(
      JSON.parse(await readFile(path.resolve("test-results", schema, "runtime.json"), "utf8")),
      runtime,
    );
  } finally {
    if (previous === undefined) delete process.env.MEDIA_DB_SCHEMA;
    else process.env.MEDIA_DB_SCHEMA = previous;
    await database.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    await database.end();
    await rm(data, { recursive: true, force: true });
  }
});
