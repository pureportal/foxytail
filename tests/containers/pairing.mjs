import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(async ({ image, schema, output, db, api, request, route, until }) => {
  const publicCall = (action, code) =>
    request(`/api/v1/auth/device/${action}`, "POST", { device_code: code }, {}, false);
  const start = async (name = "Container cancellation") => {
    const response = await request(
      "/api/v1/auth/device/start",
      "POST",
      { device_name: name },
      {},
      false,
    );
    assert.equal(response.status, 200);
    return JSON.parse(response.body);
  };
  const pending = await start();
  assert.equal((await publicCall("cancel", pending.user_code)).status, 400);
  assert.equal((await publicCall("cancel", pending.device_code)).status, 204);
  assert.equal((await publicCall("cancel", pending.device_code)).status, 204);
  assert.equal(
    (await request("/api/v1/auth/device/approve", "POST", { user_code: pending.user_code })).status,
    404,
  );
  assert.deepEqual(JSON.parse((await publicCall("poll", pending.device_code)).body), {
    status: "cancelled",
  });

  const owner = await api("/api/v1/auth/me");
  const library = await api("/api/v1/libraries", "POST", {
    name: "Pairing stream",
    folders: [{ kind: "music", path: "/data/music" }],
  });
  const granted = await request(`/api/v1/libraries/${library.id}/grants`, "PUT", {
    profile_id: owner.profile_id,
    allow: true,
  });
  assert.equal(granted.status, 204);
  let item;
  await until(async () => {
    item = (await api(`/api/v1/items?library_id=${library.id}`)).items[0];
    return Boolean(item);
  });
  const challenge = await start();
  await api("/api/v1/auth/device/approve", "POST", {
    user_code: challenge.user_code,
    administration: false,
  });
  const polled = await publicCall("poll", challenge.device_code);
  assert.equal(polled.status, 200);
  const approval = JSON.parse(polled.body);
  assert.equal(approval.status, "approved");
  const headers = { Authorization: `Bearer ${approval.access_token}` };
  const identity = JSON.parse(
    (await request("/api/v1/auth/me", "GET", undefined, headers, false)).body,
  );
  assert.equal(identity.admin, false);
  assert.equal(identity.unlocked, false);
  await db.query(
    `UPDATE "${schema}".sessions SET access_expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
    [identity.session_id],
  );
  assert.equal((await request("/api/v1/auth/me", "GET", undefined, headers, false)).status, 401);
  const refreshBody = {
    server_id: approval.server_id,
    refresh_token: approval.refresh_token,
    request_id: randomUUID(),
  };
  const refresh = (body) => request("/api/v1/auth/device/refresh", "POST", body, {}, false);
  const renewedResponse = await refresh(refreshBody);
  assert.equal(renewedResponse.status, 200);
  const renewed = JSON.parse(renewedResponse.body);
  assert.equal(renewed.session_id, identity.session_id);
  assert(renewed.access_token !== approval.access_token);
  assert(renewed.refresh_token !== approval.refresh_token);
  const retried = await refresh(refreshBody);
  assert.equal(retried.status, 200);
  const retryCredential = JSON.parse(retried.body);
  assert(retryCredential.access_token === renewed.access_token);
  assert(retryCredential.refresh_token === renewed.refresh_token);
  assert.equal((await request("/api/v1/auth/me", "GET", undefined, headers, false)).status, 401);
  headers.Authorization = `Bearer ${renewed.access_token}`;
  assert.equal((await request("/api/v1/auth/me", "GET", undefined, headers, false)).status, 200);
  const playback = await request(
    "/api/v1/playback/sessions",
    "POST",
    {
      item_id: item.id,
      music_only: true,
      capabilities: { containers: ["mp4"], audio_codecs: ["aac"], video_codecs: [] },
    },
    headers,
    false,
  );
  assert.equal(playback.status, 200);
  const session = JSON.parse(playback.body);
  assert.equal(session.plan.mode, "audio-transcode");
  const manifest = route(session.media_url);
  const child = manifest.replace("index.m3u8", "init.mp4");
  await until(async () => (await request(manifest, "HEAD", undefined, {}, false)).status === 200);
  assert.equal((await request(child, "HEAD", undefined, {}, false)).status, 200);
  for (const endpoint of ["pairing-policy", "pairing-history"])
    assert.equal(
      (await request(`/api/v1/server/${endpoint}`, "GET", undefined, headers, false)).status,
      403,
    );
  const policyPath = "/api/v1/server/pairing-policy";
  const initialPolicy = await api(policyPath);
  const awaitingPolicy = await start("Container policy waiting");
  const restricted = await api(policyPath, "PUT", {
    ...initialPolicy,
    approvers: { mode: "selected", account_ids: [owner.account_id] },
  });
  assert.deepEqual(restricted.approvers, { mode: "selected", account_ids: [owner.account_id] });
  const disabled = await api(policyPath, "PUT", { ...restricted, enabled: false });
  assert.equal((await api("/.well-known/media-platform")).pairing_supported, false);
  const rejected = await request(
    "/api/v1/auth/device/start",
    "POST",
    { device_name: "Disabled container" },
    {},
    false,
  );
  assert.equal(rejected.status, 403);
  assert.deepEqual(JSON.parse(rejected.body), { error: "pairing_disabled" });
  assert.equal((await request("/api/v1/auth/me", "GET", undefined, headers, false)).status, 200);
  assert.equal((await request(manifest, "HEAD", undefined, {}, false)).status, 200);
  await api(policyPath, "PUT", { ...disabled, enabled: true, approvers: { mode: "all" } });
  assert.deepEqual(JSON.parse((await publicCall("poll", awaitingPolicy.device_code)).body), {
    status: "cancelled",
  });
  assert.equal((await request(policyPath, "PUT", initialPolicy)).status, 409);
  const history = await api("/api/v1/server/pairing-history");
  assert.deepEqual(
    history.items
      .filter((entry) => entry.device_name === "Container policy waiting")
      .map((entry) => entry.event),
    ["cancelled", "started"],
  );
  for (const secret of [
    awaitingPolicy.device_code,
    awaitingPolicy.user_code,
    approval.access_token,
    approval.refresh_token,
    renewed.access_token,
    renewed.refresh_token,
  ])
    assert(
      !JSON.stringify(history).includes(secret),
      "Pairing history exposed an enrollment secret",
    );
  assert.equal((await publicCall("cancel", challenge.device_code)).status, 204);
  assert.equal((await publicCall("cancel", challenge.device_code)).status, 204);
  assert.equal((await request("/api/v1/auth/me", "GET", undefined, headers, false)).status, 401);
  assert.equal((await request(manifest, "GET", undefined, {}, false)).status, 404);
  assert.equal((await request(child, "HEAD", undefined, {}, false)).status, 404);
  assert.equal(
    (
      await refresh({
        ...refreshBody,
        refresh_token: renewed.refresh_token,
        request_id: randomUUID(),
      })
    ).status,
    401,
  );
  assert.equal((await api("/api/v1/auth/me")).session_id, owner.session_id);
  const sessions = (
    await db.query(
      `SELECT p.status,p.session_id,s.revoked,s.unlocked_until FROM "${schema}".pairing p JOIN "${schema}".sessions s ON s.id=p.session_id`,
    )
  ).rows;
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].status, "cancelled");
  assert.equal(sessions[0].session_id, identity.session_id);
  assert.equal(sessions[0].revoked, true);
  assert.equal(sessions[0].unlocked_until, null);
  const migration = (
    await db.query(
      `SELECT max(version)::int version FROM "${schema}"._sqlx_migrations WHERE success`,
    )
  ).rows[0].version;
  const migrationFiles = await readdir(new URL("../../crates/server/migrations/", import.meta.url));
  const expectedMigration = Math.max(
    ...migrationFiles
      .filter((name) => /^\d+_.+\.sql$/.test(name))
      .map((name) => Number(name.split("_")[0])),
  );
  assert.equal(migration, expectedMigration);
  const invitation = await api("/api/v1/auth/device/invitations", "POST");
  const invitationUri = new URL(invitation.invitation_uri);
  assert.equal(invitationUri.pathname, "/pair");
  assert.equal(invitationUri.search, "");
  const invitationFields = new URLSearchParams(invitationUri.hash.slice(1));
  const claimed = await request(
    "/api/v1/auth/device/invitations/claim",
    "POST",
    {
      server_id: invitationFields.get("server_id"),
      invitation_code: invitationFields.get("invitation"),
      device_name: "Container invitation",
    },
    {},
    false,
  );
  assert.equal(claimed.status, 200);
  const invitedDevice = JSON.parse(claimed.body);
  const invitationPath = `/api/v1/auth/device/invitations/${invitation.id}`;
  assert.equal((await api(invitationPath)).user_code, invitedDevice.user_code);
  await api("/api/v1/auth/device/approve", "POST", { user_code: invitedDevice.user_code });
  const invitedApproval = JSON.parse((await publicCall("poll", invitedDevice.device_code)).body);
  assert.equal(invitedApproval.status, "approved");
  const invitedHeaders = { Authorization: `Bearer ${invitedApproval.access_token}` };
  const invitedIdentity = JSON.parse(
    (await request("/api/v1/auth/me", "GET", undefined, invitedHeaders, false)).body,
  );
  assert.equal(invitedIdentity.profile_id, owner.profile_id);
  assert.equal(invitedIdentity.admin, false);
  assert.equal(invitedIdentity.unlocked, false);
  assert.equal((await request(invitationPath, "DELETE")).status, 204);
  assert.equal(
    (await request("/api/v1/auth/me", "GET", undefined, invitedHeaders, false)).status,
    401,
  );
  const invitationHistory = JSON.stringify(await api("/api/v1/server/pairing-history"));
  for (const secret of [
    invitationFields.get("invitation"),
    invitedDevice.device_code,
    invitedDevice.user_code,
    invitedApproval.access_token,
    invitedApproval.refresh_token,
  ])
    assert(!invitationHistory.includes(secret));
  const replayChallenge = await start("Container refresh replay");
  await api("/api/v1/auth/device/approve", "POST", { user_code: replayChallenge.user_code });
  const replayGrant = JSON.parse((await publicCall("poll", replayChallenge.device_code)).body);
  const replayBody = {
    server_id: replayGrant.server_id,
    refresh_token: replayGrant.refresh_token,
    request_id: randomUUID(),
  };
  const replacementResponse = await refresh(replayBody);
  assert.equal(replacementResponse.status, 200);
  const replacement = JSON.parse(replacementResponse.body);
  assert.equal((await refresh({ ...replayBody, request_id: randomUUID() })).status, 401);
  assert.equal(
    (
      await request(
        "/api/v1/auth/me",
        "GET",
        undefined,
        { Authorization: `Bearer ${replacement.access_token}` },
        false,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await refresh({
        ...replayBody,
        refresh_token: replacement.refresh_token,
        request_id: randomUUID(),
      })
    ).status,
    401,
  );
  const audits = (
    await db.query(
      `SELECT row_to_json(event) FROM "${schema}".audit_events event WHERE action='device_refresh_reused'`,
    )
  ).rows;
  assert.equal(audits.length, 1);
  for (const secret of [
    replayGrant.access_token,
    replayGrant.refresh_token,
    replacement.access_token,
    replacement.refresh_token,
  ])
    assert(!JSON.stringify(audits).includes(secret));
  await writeFile(
    path.join(output, "container-pairing.json"),
    JSON.stringify(
      {
        recordedAt: new Date().toISOString(),
        image,
        schema,
        migration,
        trustedTls: true,
        realPostgreSqlAndRedis: true,
        pendingCancellation: true,
        issuedSessionRevoked: true,
        manifestAndChildDenied: true,
        repeatedCancellation: true,
        publicCodeRejected: true,
        ownerPreserved: true,
        enrollmentPolicy: true,
        accountAllowlist: true,
        historySecretsAbsent: true,
        establishedDevicePreservedByPolicy: true,
        invitationConsent: true,
        invitationCancellationRevokesAccess: true,
        invitationSecretsAbsentFromHistory: true,
        expiredAccessDenied: true,
        rotatingCredentials: true,
        sameRequestRetry: true,
        revokedRefreshDenied: true,
        replayRevokesCredentialFamily: true,
        refreshAuditSecretsAbsent: true,
      },
      null,
      2,
    ) + "\n",
  );
  console.log("Production container pairing cancellation and media revocation passed.");
});
