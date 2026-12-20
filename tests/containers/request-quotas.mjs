import assert from "node:assert/strict";
import { randomBytes, randomInt } from "node:crypto";
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { withCacheContainers } from "./cache-fixture.mjs";

await withCacheContainers(async ({ image, schema, output, db, api, request }) => {
  assert.match(schema, /^[a-z][a-z0-9_]{1,62}$/);
  const owner = await api("/api/v1/me");
  const policyPath = `/api/v1/profiles/${owner.profile_id}/request-policy`;
  const initial = await api(policyPath);
  assert.equal(initial.auto_approve, false);
  const policy = await api(policyPath, "PUT", {
    revision: initial.revision,
    auto_approve: false,
    daily_limit: 3,
  });
  assert.equal(
    (
      await request(policyPath, "PUT", {
        revision: initial.revision,
        auto_approve: false,
        daily_limit: 9,
      })
    ).status,
    409,
  );
  const challenge = await api("/api/v1/auth/device/start", "POST", {
    device_name: "Container quota viewer",
  });
  await api("/api/v1/device-pairings/approve", "POST", {
    user_code: challenge.user_code,
    administration: false,
  });
  const approval = await api("/api/v1/auth/device/poll", "POST", {
    device_code: challenge.device_code,
  });
  assert.equal(approval.status, "approved");
  const headers = { Authorization: `Bearer ${approval.access_token}` };
  assert.equal((await request(policyPath, "GET", undefined, headers, false)).status, 403);
  assert.equal((await request("/api/v1/profiles", "GET", undefined, headers, false)).status, 403);
  assert.equal(
    (
      await request(
        "/api/v1/accounts",
        "POST",
        { username: "quota-bypass", password: "Quota bypass password", adult: false },
        headers,
        false,
      )
    ).status,
    403,
  );
  const attempts = await Promise.all(
    Array.from({ length: 8 }, (_, index) =>
      request(
        "/api/v1/requests",
        "POST",
        { kind: "movie", title: `Container quota ${index}` },
        headers,
        false,
      ),
    ),
  );
  const successful = attempts.flatMap((response, index) => {
    if (response.status === 200)
      return [{ ...JSON.parse(response.body), title: `Container quota ${index}` }];
    assert.equal(response.status, 429);
    assert.equal(JSON.parse(response.body).error, "request_quota_reached");
    return [];
  });
  assert.equal(successful.length, 3);
  assert(successful.every((value) => value.status === "awaiting_approval"));
  let usage = await api("/api/v1/requests/quota");
  assert.equal(usage.used, 3);
  assert.equal(usage.remaining, 0);
  assert(usage.next_available_at);
  const repeated = await request(
    "/api/v1/requests",
    "POST",
    { kind: "movie", title: successful[0].title },
    headers,
    false,
  );
  assert.equal(repeated.status, 200);
  assert.equal(JSON.parse(repeated.body).id, successful[0].id);
  assert.equal((await api("/api/v1/requests/quota")).used, 3);
  assert.equal(
    (
      await request(
        `/api/v1/requests/${successful[0].id}`,
        "PATCH",
        { status: "cancelled" },
        headers,
        false,
      )
    ).status,
    204,
  );
  assert.equal((await api("/api/v1/requests/quota")).used, 3);
  assert.equal(
    (
      await request(
        "/api/v1/requests",
        "POST",
        { kind: "movie", title: "Container after cancellation" },
        headers,
        false,
      )
    ).status,
    429,
  );
  const disabled = await api(policyPath, "PUT", {
    revision: policy.revision,
    auto_approve: false,
    daily_limit: 0,
  });
  usage = await api("/api/v1/requests/quota");
  assert.equal(usage.remaining, 0);
  assert.equal(usage.next_available_at, null);
  assert.equal(
    (await request("/api/v1/requests/quota?protected=true", "GET", undefined, headers, false))
      .status,
    404,
  );
  const account = await api("/api/v1/accounts", "POST", {
    username: "container-quota-member",
    password: randomBytes(24).toString("hex"),
    adult: false,
    admin: false,
  });
  const choices = await api("/api/v1/profiles?query=container-quota-member");
  assert.equal(choices.items.length, 1);
  const target = choices.items[0].id;
  const foreignPath = `/api/v1/profiles/${target}/request-policy`;
  const foreign = await api(foreignPath);
  assert.equal(
    (
      await api(foreignPath, "PUT", {
        revision: foreign.revision,
        auto_approve: false,
        daily_limit: 1,
      })
    ).daily_limit,
    1,
  );
  assert.equal((await api(policyPath)).daily_limit, 0);
  assert.equal((await request(foreignPath, "GET", undefined, headers, false)).status, 403);
  assert.equal(choices.items[0].account_name, "container-quota-member");
  assert(!JSON.stringify(choices).includes("password"));
  const accountRows = await db.query(`SELECT account_id FROM "${schema}".profiles WHERE id=$1`, [
    target,
  ]);
  assert.equal(accountRows.rows[0].account_id, account.id);
  await api(policyPath, "PUT", {
    revision: disabled.revision,
    auto_approve: false,
    daily_limit: 2,
  });
  await db.query(
    `UPDATE "${schema}".request_quota_usage SET used_at=clock_timestamp()-interval '25 hours' WHERE profile_id=$1`,
    [owner.profile_id],
  );
  assert.equal(
    (
      await request(
        "/api/v1/requests",
        "POST",
        { kind: "movie", title: "Container after window expiry" },
        headers,
        false,
      )
    ).status,
    200,
  );
  usage = await api("/api/v1/requests/quota");
  assert.equal(usage.used, 1);
  assert.equal(usage.remaining, 1);
  assert.equal(
    (
      await db.query(
        `SELECT count(*)::integer count FROM "${schema}".request_quota_usage WHERE profile_id=$1`,
        [owner.profile_id],
      )
    ).rows[0].count,
    1,
  );
  const administratorPin = String(randomInt(10_000_000, 100_000_000));
  assert.equal(
    (
      await request("/api/v1/settings/protected-pin", "PUT", {
        password: process.env.MEDIA_BOOTSTRAP_PASSWORD,
        pin: administratorPin,
      })
    ).status,
    204,
  );
  await api("/api/v1/protected-libraries/unlock", "POST", { pin: administratorPin });
  const username = "container-private-quota-member";
  const password = randomBytes(24).toString("hex");
  await api("/api/v1/accounts", "POST", { username, password, adult: true, admin: false });
  const privateProfiles = await api(`/api/v1/profiles?query=${username}`);
  assert.equal(privateProfiles.items.length, 1);
  const privateProfile = privateProfiles.items[0].id;
  const privatePath = `/api/v1/profiles/${privateProfile}/request-policy?protected=true`;
  const initialPrivatePolicy = await api(privatePath);
  const privatePolicy = await api(privatePath, "PUT", {
    revision: initialPrivatePolicy.revision,
    auto_approve: false,
    daily_limit: 1,
  });
  const memberLogin = await request(
    "/api/v1/auth/login",
    "POST",
    { username, password },
    {},
    false,
  );
  assert.equal(memberLogin.status, 200);
  const memberHeaders = {
    Cookie: memberLogin.headers["set-cookie"].map((value) => value.split(";")[0]).join("; "),
    "X-CSRF-Token": JSON.parse(memberLogin.body).csrf,
  };
  const memberPin = String(randomInt(10_000_000, 100_000_000));
  assert.equal(
    (
      await request(
        "/api/v1/settings/protected-pin",
        "PUT",
        { password, pin: memberPin },
        memberHeaders,
        false,
      )
    ).status,
    204,
  );
  assert.equal(
    (
      await request(
        "/api/v1/protected-libraries/unlock",
        "POST",
        { pin: memberPin },
        memberHeaders,
        false,
      )
    ).status,
    200,
  );
  assert.equal(
    (
      await request(
        "/api/v1/requests",
        "POST",
        { kind: "adult", protected: true, title: "Container managed private quota" },
        memberHeaders,
        false,
      )
    ).status,
    200,
  );
  const privateDenied = await request(
    "/api/v1/requests",
    "POST",
    { kind: "adult", protected: true, title: "Container managed private excess" },
    memberHeaders,
    false,
  );
  assert.equal(privateDenied.status, 429);
  assert.equal(JSON.parse(privateDenied.body).error, "request_quota_reached");
  const memberUsage = JSON.parse(
    (await request("/api/v1/requests/quota?protected=true", "GET", undefined, memberHeaders, false))
      .body,
  );
  assert.equal(memberUsage.used, 1);
  assert.equal(memberUsage.remaining, 0);
  assert.deepEqual(await api(privatePath), privatePolicy);
  assert.deepEqual(Object.keys(privatePolicy).sort(), [
    "auto_approve",
    "daily_limit",
    "profile_id",
    "protected",
    "revision",
  ]);
  assert.equal((await api("/api/v1/requests/quota?protected=true")).used, 0);
  assert(
    !(await api("/api/v1/requests")).some(
      (value) => value.title === "Container managed private quota",
    ),
  );
  assert.equal(
    (await request(`/api/v1/requests/quota?protected=true&profileId=${privateProfile}`)).status,
    400,
  );
  assert.equal((await request("/api/v1/protected-libraries/lock", "POST")).status, 204);
  assert.equal((await request(privatePath)).status, 404);
  const currentPolicy = await api(policyPath);
  const automatic = await api(policyPath, "PUT", {
    revision: currentPolicy.revision,
    daily_limit: null,
    auto_approve: true,
  });
  const automaticallyApproved = await request(
    "/api/v1/requests",
    "POST",
    { kind: "movie", title: "Container policy approval" },
    headers,
    false,
  );
  assert.equal(automaticallyApproved.status, 200);
  assert.equal(JSON.parse(automaticallyApproved.body).status, "monitoring");
  await api(policyPath, "PUT", {
    revision: automatic.revision,
    daily_limit: null,
    auto_approve: false,
  });
  const reviewRequired = await request(
    "/api/v1/requests",
    "POST",
    { kind: "movie", title: "Container policy review required" },
    headers,
    false,
  );
  assert.equal(reviewRequired.status, 200);
  assert.equal(JSON.parse(reviewRequired.body).status, "awaiting_approval");
  await writeFile(
    path.join(output, "container-request-quotas.json"),
    JSON.stringify(
      {
        imageId: image,
        managedProtectedPolicy: true,
        configurableApprovals: true,
        protectedActivityIsolated: true,
        schema,
        trustedTls: true,
        concurrentAttempts: 8,
        accepted: 3,
        revisionConflicts: true,
        idempotentDuplicates: true,
        cancellationRetainsUsage: true,
        zeroLimit: true,
        protectedCountersHidden: true,
        viewingDeviceCannotCreateProfilesOrChangeLimits: true,
        crossAccountProfileSelection: true,
        rollingWindowAndLedgerCleanup: true,
      },
      null,
      2,
    ) + "\n",
  );
  console.log(
    "Production request quotas verified over trusted HTTPS with real concurrent requests and persistent usage.",
  );
});
