import assert from "node:assert/strict";

export async function verifyPermissionScope({ api, request, route, until, library, item }) {
  const identity = await api("/api/v1/auth/me");
  const headers = {
    "X-Foxytail-Profile": identity.profile_id,
    "X-Foxytail-Permissions": identity.permissions_version,
  };
  assert.equal((await request("/api/v1/auth/me", "GET", undefined, headers)).status, 200);
  const playback = await api("/api/v1/playback/sessions", "POST", {
    item_id: item,
    music_only: true,
    capabilities: { containers: ["mp4"], audio_codecs: ["aac"], video_codecs: [] },
  });
  await until(async () => (await request(route(playback.media_url), "HEAD")).status === 200);
  assert.equal(
    (
      await request(`/api/v1/libraries/${library}/grants`, "PUT", {
        profile_id: identity.profile_id,
        allow: false,
      })
    ).status,
    204,
  );
  for (const [path, method] of [
    ["/api/v1/auth/me", "GET"],
    [`/api/v1/items/${item}/favorite`, "PUT"],
  ]) {
    const stale = await request(path, method, undefined, headers);
    assert.equal(stale.status, 409);
    assert.equal(JSON.parse(stale.body).error, "session_changed");
  }
  const restored = await api("/api/v1/auth/me");
  assert.equal(restored.session_id, identity.session_id);
  assert.notEqual(restored.permissions_version, identity.permissions_version);
  assert.equal(restored.unlocked, false);
  assert.equal((await request(route(playback.media_url), "HEAD")).status, 404);
  assert.equal(
    (
      await request("/api/v1/auth/me", "GET", undefined, {
        ...headers,
        "X-Foxytail-Permissions": restored.permissions_version,
      })
    ).status,
    200,
  );
  return {
    permissionVersionChanges: true,
    staleCookieScopeRejected: true,
    cancelledMediaAfterGrantRemoval: true,
    sessionTokenRetainedAfterGrantRemoval: true,
  };
}
