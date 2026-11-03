import assert from "node:assert/strict";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("deployed local lyrics bind the actual FLAC source and revoke with playback", async () => {
  const client = await deploymentClient(process.env.COMPOSE_TEST_URL, process.env.COMPOSE_TEST_CA);
  await client.login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  const item = (await client.json("/api/v1/items?query=Container%20Track")).items.find(
    (item) => item.title === "Container Track",
  );
  assert.ok(item);
  const session = await client.json("/api/v1/playback/sessions", {
    method: "POST",
    data: {
      item_id: item.id,
      music_only: true,
      capabilities: { containers: ["flac"], audio_codecs: ["flac"], video_codecs: [] },
    },
  });
  const route = `/api/v1/playback/sessions/${session.session_id}/lyrics`;
  try {
    const response = await client.request(route);
    assert.equal(response.status, 200);
    assert.match(response.headers["cache-control"], /private.*no-store/);
    const lyrics = JSON.parse(response.body.toString("utf8"));
    assert.equal(lyrics.file_id, session.file_id);
    assert.equal(lyrics.source_fingerprint, session.source_fingerprint);
    assert.equal(lyrics.timed, true);
    assert.deepEqual(
      lyrics.lines.map((line) => [line.start_ms, line.text]),
      [
        [0, "Deployment opening"],
        [2000, "Deployment verse"],
        [4000, ""],
      ],
    );
    const head = await client.request(route, { method: "HEAD" });
    assert.equal(head.status, 200);
    assert.equal(head.body.length, 0);
    assert.equal((await client.request(route, { authenticated: false })).status, 401);
  } finally {
    assert.equal(
      (
        await client.request(`/api/v1/playback/sessions/${session.session_id}`, {
          method: "DELETE",
        })
      ).status,
      204,
    );
  }
  assert.equal((await client.request(route)).status, 404);
});
