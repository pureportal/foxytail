import assert from "node:assert/strict";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("deployed library scan schedules persist and reject stale configuration", async () => {
  for (const name of [
    "COMPOSE_TEST_URL",
    "COMPOSE_TEST_CA",
    "COMPOSE_TEST_USERNAME",
    "COMPOSE_TEST_PASSWORD",
  ])
    assert.ok(process.env[name], `${name} is required`);
  const { request, json, login } = await deploymentClient(
    process.env.COMPOSE_TEST_URL,
    process.env.COMPOSE_TEST_CA,
  );
  await login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  const library = (await json("/api/v1/libraries")).find(
    (entry) => entry.name === "Compose verification series",
  );
  assert.ok(library);
  const route = `/api/v1/libraries/${library.id}/scan-schedule`;
  const initial = await json(route);
  try {
    const configured = await json(route, {
      method: "PUT",
      data: { revision: initial.revision, interval_seconds: 300 },
    });
    assert.equal(configured.revision, initial.revision + 1);
    assert.equal(configured.interval_seconds, 300);
    assert.ok(new Date(configured.next_scan_at).getTime() > Date.now());
    assert.equal(
      (
        await request(route, {
          method: "PUT",
          data: { revision: initial.revision, interval_seconds: 600 },
        })
      ).status,
      409,
    );
    await login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
    assert.deepEqual(await json(route), configured);
    const disabled = await json(route, {
      method: "PUT",
      data: { revision: configured.revision, interval_seconds: null },
    });
    assert.equal(disabled.interval_seconds, null);
    assert.equal(disabled.next_scan_at, null);
    assert.equal(disabled.revision, configured.revision + 1);
  } finally {
    const current = await json(route);
    if (current.interval_seconds !== initial.interval_seconds)
      await json(route, {
        method: "PUT",
        data: { revision: current.revision, interval_seconds: initial.interval_seconds },
      });
  }
});
