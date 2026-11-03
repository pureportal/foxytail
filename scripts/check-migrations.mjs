import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, readdir } from "node:fs/promises";
import { config } from "dotenv";
import pg from "pg";

config({ quiet: true });
const schema = process.env.MEDIA_DB_SCHEMA ?? "foxytail";
assert.match(schema, /^[a-z][a-z0-9_]{0,62}$/);
const directory = new URL("../crates/server/migrations/", import.meta.url);
const files = (await readdir(directory)).filter((name) => /^\d+_.+\.sql$/.test(name)).sort();
assert(files.length > 0, "Migration sources are missing");
for (const name of ["DB_HOST", "DB_NAME", "DB_USERNAME"])
  assert(process.env[name], `${name} is required`);
const password = process.env.DB_PASSWORD_FILE
  ? (await readFile(process.env.DB_PASSWORD_FILE, "utf8")).trim()
  : process.env.DB_PASSWORD;
assert(password, "Set DB_PASSWORD or DB_PASSWORD_FILE");
const database = new pg.Client({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT ?? 5432),
  database: process.env.DB_NAME,
  user: process.env.DB_USERNAME,
  password,
});
try {
  await database.connect();
  const { rows } = await database.query(
    `SELECT version,success,checksum FROM "${schema}"._sqlx_migrations ORDER BY version`,
  );
  assert.equal(rows.length, files.length, "Applied migrations differ from the source set");
  for (let index = 0; index < files.length; index++) {
    const file = files[index];
    const row = rows[index];
    assert.equal(row.version, BigInt(file.split("_")[0]).toString(), `Migration version: ${file}`);
    assert.equal(row.success, true, `Migration failed: ${file}`);
    const checksum = createHash("sha384")
      .update(await readFile(new URL(file, directory)))
      .digest();
    assert.deepEqual(row.checksum, checksum, `Migration checksum: ${file}`);
  }
  console.log(`All ${files.length} applied migrations match their source checksums.`);
} finally {
  await database.end();
}
