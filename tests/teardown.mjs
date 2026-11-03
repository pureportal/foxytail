import pg from "pg";
import path from "node:path";
import { rm, readFile, readlink, mkdir, copyFile, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
export default async function teardown() {
  const schema = process.env.MEDIA_DB_SCHEMA;
  if (!schema || !/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
  const data = path.resolve("data", schema);
  const diagnostics = path.resolve("test-results", schema);
  const parent = path.resolve("data");
  if (!data.startsWith(`${parent}${path.sep}`)) throw new Error("Unsafe cleanup path");
  await mkdir(diagnostics, { recursive: true });
  const missingFiles = [];
  const missingTables = [];
  const failures = [];
  let pids;
  try {
    pids = JSON.parse(await readFile(path.join(data, "processes.json"), "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
    missingFiles.push("processes.json");
    pids = [];
  }
  if (!Array.isArray(pids) || pids.some((pid) => !Number.isInteger(pid) || pid < 1))
    throw new Error("Invalid test process manifest");
  for (const pid of pids) {
    try {
      if (process.platform === "win32") {
        const executable = path.join(data, "media-server.exe").replaceAll("'", "''");
        await promisify(execFile)(
          "powershell.exe",
          [
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            `$ErrorActionPreference='Stop'; try{$entry=Get-Process -Id ${pid}} catch{if($_.FullyQualifiedErrorId -like 'NoProcessFoundForGivenId,*'){exit 0}; throw}; if($entry.Path -eq '${executable}'){Stop-Process -InputObject $entry}; exit 0`,
          ],
          { windowsHide: true },
        );
      } else {
        try {
          const executable = await readlink(`/proc/${pid}/exe`);
          if (executable === path.join(data, "media-server")) process.kill(pid);
        } catch (error) {
          if (error.code !== "ESRCH" && error.code !== "ENOENT") throw error;
        }
      }
    } catch (error) {
      failures.push(error);
    }
  }
  for (const filename of ["serve.log", "worker.log", "runtime.json"]) {
    try {
      await copyFile(path.join(data, filename), path.join(diagnostics, filename));
    } catch (error) {
      if (error.code === "ENOENT") missingFiles.push(filename);
      else failures.push(error);
    }
  }
  const client = new pg.Client({
    host: process.env.DB_HOST,
    port: Number(process.env.DB_PORT),
    database: process.env.DB_NAME,
    user: process.env.DB_USERNAME,
    password: process.env.DB_PASSWORD,
    connectionTimeoutMillis: 10000,
  });
  try {
    await client.connect();
    try {
      const queries = [
        [
          "acquisitions",
          `SELECT a.id,a.status,r.status AS request_status,r.reason,a.source_directory,a.details->'import_manifest' AS manifest,i.options->'download_path' AS mapping FROM ${schema}.acquisitions a JOIN ${schema}.requests r ON r.id=a.request_id JOIN ${schema}.integrations i ON i.id=a.integration_id WHERE NOT r.protected AND a.library_id IS NOT NULL`,
        ],
        [
          "playback",
          `SELECT a.id,a.state,a.error_code,a.budget_bytes,a.bytes,j.state AS job_state,j.error_code AS job_error FROM ${schema}.playback_artifacts a LEFT JOIN ${schema}.jobs j ON j.kind='transcode' AND j.payload->>'artifact_id'=a.id::text ORDER BY a.id LIMIT 128`,
        ],
        [
          "jobs",
          `SELECT id,kind,state,attempts,error_code,available_at,lease_until,reschedule_requested FROM ${schema}.jobs ORDER BY created_at DESC LIMIT 256`,
        ],
      ];
      for (const [name, sql] of queries) {
        try {
          const result = await client.query(sql);
          await writeFile(
            path.join(diagnostics, `${name}.json`),
            JSON.stringify(result.rows, null, 2),
          );
        } catch (error) {
          if (error.code === "42P01") missingTables.push(name);
          else failures.push(error);
        }
      }
    } finally {
      await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    }
  } catch (error) {
    failures.push(error);
  } finally {
    try {
      await client.end();
    } catch (error) {
      failures.push(error);
    }
    await writeFile(
      path.join(diagnostics, "teardown.json"),
      JSON.stringify(
        {
          missingFiles,
          missingTables,
          failures: failures.map((error) => ({ name: error.name, code: error.code })),
        },
        null,
        2,
      ) + "\n",
    );
    if (!failures.length) await rm(data, { recursive: true, force: true });
  }
  if (failures.length) throw new AggregateError(failures, "Test fixture cleanup failed");
}
