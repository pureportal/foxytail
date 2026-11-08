import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(async ({ image, schema, output, db, api, request }) => {
  const password = process.env.MEDIA_BOOTSTRAP_PASSWORD;
  assert(password);
  const pin = String(randomInt(10_000_000, 100_000_000));
  const replacement = String(randomInt(10_000_000, 100_000_000));
  const change = (value, secret = password) =>
    request("/api/v1/protected/pin", "PUT", { pin: value, password: secret });
  const unlock = (value, headers = {}, authenticated = true) =>
    request("/api/v1/protected/unlock", "POST", { pin: value }, headers, authenticated);
  assert.equal((await change(pin)).status, 204);
  assert.equal((await unlock(pin)).status, 200);
  assert.equal((await api("/api/v1/auth/me")).unlocked, true);
  const challenge = await api("/api/v1/auth/device/start", "POST", {
    device_name: "PIN revocation device",
  });
  await api("/api/v1/auth/device/approve", "POST", { user_code: challenge.user_code });
  const issued = await api("/api/v1/auth/device/poll", "POST", {
    device_code: challenge.device_code,
  });
  assert.equal(issued.status, "approved");
  const headers = { Authorization: `Bearer ${issued.access_token}` };
  assert.equal((await unlock(pin, headers, false)).status, 200);
  const pairedIdentity = JSON.parse(
    (await request("/api/v1/auth/me", "GET", undefined, headers, false)).body,
  );
  assert.equal(pairedIdentity.admin, false);
  assert.equal(pairedIdentity.unlocked, true);
  const before = await db.query(`SELECT pin_hash FROM "${schema}".accounts`);
  assert.equal(before.rows.length, 1);
  assert.equal((await change(replacement, randomBytes(24).toString("hex"))).status, 401);
  const rejected = await db.query(`SELECT pin_hash FROM "${schema}".accounts`);
  assert.equal(rejected.rows[0].pin_hash, before.rows[0].pin_hash);
  assert.equal((await api("/api/v1/auth/me")).unlocked, true);
  assert.equal((await change(replacement)).status, 204);
  assert.equal((await api("/api/v1/auth/me")).unlocked, false);
  assert.equal(
    JSON.parse((await request("/api/v1/auth/me", "GET", undefined, headers, false)).body).unlocked,
    false,
  );
  const unlocked = await db.query(
    `SELECT count(*)::integer AS count FROM "${schema}".sessions WHERE unlocked_until IS NOT NULL`,
  );
  assert.equal(unlocked.rows[0].count, 0);
  assert.equal((await unlock(pin)).status, 403);
  assert.equal((await unlock(replacement)).status, 200);
  assert.equal((await api("/api/v1/auth/me")).unlocked, true);
  assert.equal((await request("/api/v1/protected/lock", "POST")).status, 204);
  assert.equal((await api("/api/v1/auth/me")).unlocked, false);
  await writeFile(
    path.join(output, "container-pin.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        image,
        schema,
        initialPinUnlocks: true,
        incorrectPasswordPreservesPin: true,
        replacementRelocksAllSessions: true,
        previousPinRejected: true,
        replacementPinUnlocks: true,
        explicitLockVerified: true,
      },
      null,
      2,
    ) + "\n",
  );
});
