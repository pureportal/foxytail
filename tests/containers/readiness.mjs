import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(async ({ request, docker, apiName, image, output }) => {
  for (const route of ["/health/live", "/health/ready"])
    assert.equal((await request(route, "GET", undefined, {}, false)).status, 200);
  await docker("exec", apiName, "media-server", "healthcheck");
  await writeFile(
    path.join(output, "container-readiness.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        image,
        trustedTls: true,
        actualPostgresAndRedis: true,
        publicLivenessAndReadiness: true,
        packagedHealthcheck: true,
        nonRootReadOnlyRuntime: true,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Production Linux health endpoints and packaged healthcheck passed.");
});
