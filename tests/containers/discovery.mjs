import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { withCacheContainers } from "./cache-fixture.mjs";
import { verifyDiscoveryAnnouncer } from "./discovery-announcer.mjs";

assert.equal(
  process.platform,
  "linux",
  "Run the host-network discovery check on the Linux Docker host",
);
assert(!process.env.FOXYTAIL_TEST_DOCKER_DISTRIBUTION);

await withCacheContainers(async ({ run, image, schema, origin, output, db, docker, hostPath }) => {
  const qualification = await verifyDiscoveryAnnouncer({
    docker,
    database: db,
    schema,
    async openDatabase() {
      const client = new pg.Client({
        host: process.env.DB_HOST,
        port: Number(process.env.DB_PORT),
        database: process.env.DB_NAME,
        user: process.env.DB_USERNAME,
        password: process.env.DB_PASSWORD,
      });
      await client.connect();
      return client;
    },
    async launch(name, trusted) {
      return docker(
        "run",
        ...(trusted ? ["--detach"] : []),
        "--name",
        name,
        "--network",
        "host",
        "--user",
        "1000:1000",
        "--read-only",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges:true",
        "--tmpfs",
        "/tmp:rw,nosuid,nodev,size=8m",
        "--memory",
        "128m",
        "--cpus",
        "0.25",
        "--env",
        "RUST_LOG=media_server=info",
        "--mount",
        `type=bind,src=${await hostPath(process.env.NATIVE_TEST_TLS_CA)},dst=/run/discovery-ca.pem,readonly`,
        image,
        "announce",
        "--origin",
        origin,
        "--address",
        "127.0.0.1",
        ...(trusted ? ["--ca", "/run/discovery-ca.pem"] : []),
      );
    },
  });
  await writeFile(
    path.join(output, `container-discovery-${run}.json`),
    JSON.stringify({ recordedAt: new Date().toISOString(), image, qualification }, null, 2) + "\n",
  );
  console.log("Production announcer TLS, isolation and pending-verification shutdown passed.");
});
