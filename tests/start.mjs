import { spawn } from "node:child_process";
import { createReadStream, createWriteStream } from "node:fs";
import { createHash } from "node:crypto";
import { mkdir, copyFile, writeFile, cp } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { config } from "dotenv";
import pg from "pg";
import { createMediaFiles } from "./fixtures/media-files.mjs";
import { installPlusLicence } from "./fixtures/plus-licence.mjs";
config({ quiet: true });
const mediaSetting = process.env.E2E_MEDIA_FIXTURES ?? "true";
if (!["true", "false"].includes(mediaSetting)) throw new Error("Invalid media fixture setting");
const includeMedia = mediaSetting === "true";
const allowCpuTranscode = process.env.E2E_ALLOW_CPU_TRANSCODE ?? "true";
if (!["true", "false"].includes(allowCpuTranscode))
  throw new Error("Invalid CPU conversion test setting");
const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const schema = process.env.MEDIA_DB_SCHEMA;
if (!schema || !/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
const data = path.join(root, "data", schema);
const port = process.env.E2E_PORT ?? "43994";
const binary = path.join(data, process.platform === "win32" ? "media-server.exe" : "media-server");
const processes = [];
const environment = {
  ...process.env,
  MEDIA_DATA_ROOT: data,
  MEDIA_PUBLIC_BASE_URL: process.env.E2E_PUBLIC_BASE_URL ?? `http://127.0.0.1:${port}`,
  MEDIA_LISTEN: `127.0.0.1:${port}`,
  MEDIA_ALLOW_LOCAL_HTTP: "true",
  MEDIA_ALLOW_CPU_TRANSCODE: allowCpuTranscode,
  MEDIA_AUTO_MIGRATE: "true",
  MEDIA_CACHE_MAX_BYTES: "67108864",
  MEDIA_WEB_ROOT: path.join(data, "web"),
  MEDIA_PASSWORD_BREACH_CHECK: "false",
  PUREPORTAL_ACCOUNT_ENV: "test",
  PUREPORTAL_ACCOUNT_URL: "http://127.0.0.1:9",
};
async function execute(executable, args) {
  const child = spawn(executable, args, {
    cwd: root,
    env: environment,
    stdio: ["ignore", "inherit", "inherit"],
    windowsHide: true,
  });
  await new Promise((resolve, reject) => {
    child.on("error", reject);
    child.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`Command failed (${code})`)),
    );
  });
}
async function registerProcess(child) {
  if (!Number.isInteger(child.pid) || child.pid < 1)
    throw new Error("Test process could not start");
  processes.push(child.pid);
  await writeFile(path.join(data, "processes.json"), JSON.stringify(processes));
}
for (const folder of ["movies", "music", "adult", "incoming", "cache", "series"])
  await mkdir(path.join(data, folder), { recursive: true });
await mkdir(environment.MEDIA_WEB_ROOT, { recursive: true });
await cp(path.join(root, "apps/web/dist"), environment.MEDIA_WEB_ROOT, { recursive: true });
if (includeMedia) {
  await createMediaFiles(data, environment.MEDIA_FFMPEG ?? "ffmpeg", execute);
}
await copyFile(
  path.resolve(
    root,
    process.env.CARGO_TARGET_DIR ?? "target",
    "debug",
    process.platform === "win32" ? "media-server.exe" : "media-server",
  ),
  binary,
);
await execute(binary, ["migrate"]);
await installPlusLicence(path.join(data, "licence"), environment.PUREPORTAL_ACCOUNT_URL);
const backendHash = createHash("sha256");
for await (const chunk of createReadStream(binary)) backendHash.update(chunk);
const database = new pg.Client({
  host: environment.DB_HOST,
  port: Number(environment.DB_PORT),
  database: environment.DB_NAME,
  user: environment.DB_USERNAME,
  password: environment.DB_PASSWORD,
  connectionTimeoutMillis: 10000,
  statement_timeout: 10000,
});
await database.connect();
try {
  const migrations = await database.query(
    `SELECT version::text,encode(checksum,'hex') checksum FROM "${schema}"._sqlx_migrations WHERE success ORDER BY version`,
  );
  await writeFile(
    path.join(data, "runtime.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        schema,
        backendSha256: backendHash.digest("hex"),
        migrations: migrations.rows,
      },
      null,
      2,
    ) + "\n",
  );
} finally {
  await database.end();
}
const children = [];
for (const mode of ["serve", "worker"]) {
  const log = createWriteStream(path.join(data, `${mode}.log`));
  const child = spawn(binary, [mode], {
    cwd: root,
    env: environment,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  child.on("close", () => log.end());
  child.on("error", () => {
    process.stderr.write(`${mode} could not start\n`);
    process.exitCode = 1;
  });
  children.push(child);
  await registerProcess(child);
}
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    for (const child of children) child.kill();
    process.exit(0);
  });
for (const child of children)
  child.on("exit", (code) => {
    if (code) process.exit(code);
  });
setInterval(() => {}, 60000);
