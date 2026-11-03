import assert from "node:assert/strict";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("deployed worker prepares scoped SRT and positioned WebVTT captions", async () => {
  for (const name of [
    "COMPOSE_TEST_URL",
    "COMPOSE_TEST_CA",
    "COMPOSE_TEST_USERNAME",
    "COMPOSE_TEST_PASSWORD",
    "COMPOSE_TEST_VIDEO_ROOT",
  ])
    assert.ok(process.env[name], `${name} is required`);
  const client = await deploymentClient(process.env.COMPOSE_TEST_URL, process.env.COMPOSE_TEST_CA);
  await client.login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  const root = process.env.COMPOSE_TEST_VIDEO_ROOT;
  const library =
    (await client.json("/api/v1/libraries")).find(
      (entry) => entry.name === "Container captions" && entry.kinds.includes("movie"),
    ) ??
    (await client.json("/api/v1/libraries", {
      method: "POST",
      data: {
        name: "Container captions",
        managed: false,
        folders: [{ kind: "movie", path: root }],
      },
    }));
  const scan = await client.json(`/api/v1/libraries/${library.id}/scan`, { method: "POST" });
  let scanned = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    const job = (await client.json("/api/v1/jobs")).find((entry) => entry.id === scan.job_id);
    assert.notEqual(job?.state, "failed");
    if (job?.state === "done") {
      scanned = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  assert.ok(scanned, "The container worker did not scan the fixture");
  const items = await client.json(`/api/v1/items?library_id=${library.id}`);
  assert.equal(items.items.length, 1);
  const item = items.items[0];
  const files = await client.json(`/api/v1/items/${item.id}/tracks`);
  assert.equal(files.length, 1);
  const captions = files[0].sidecars;
  assert.equal(captions.length, 2);
  for (const [codec, expected] of [
    ["subrip", "Container SRT"],
    ["webvtt", "Container VTT"],
  ]) {
    const subtitle = captions.find((entry) => entry.codec === codec);
    assert.ok(subtitle?.selectable);
    const session = await client.json("/api/v1/playback/sessions", {
      method: "POST",
      data: {
        item_id: item.id,
        file_id: files[0].file_id,
        subtitle_file_id: subtitle.id,
        subtitle_offset_ms: 1250,
        capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: ["aac"] },
      },
    });
    try {
      let caption;
      for (let attempt = 0; attempt < 60; attempt++) {
        caption = await client.request(session.subtitle_url, { authenticated: false });
        if (caption.status !== 503) break;
        await new Promise((resolve) => setTimeout(resolve, 1000));
      }
      assert.equal(caption.status, 200);
      assert.match(caption.headers["content-type"], /text\/vtt/);
      assert.match(caption.headers["cache-control"], /no-store/);
      const text = caption.body.toString();
      assert.ok(text.includes(expected));
      assert.ok(text.includes("00:00:01.250 --> 00:00:05.250"));
      if (codec === "webvtt") assert.ok(text.includes("line:20% position:40%"));
      const head = await client.request(session.subtitle_url, {
        authenticated: false,
        method: "HEAD",
      });
      assert.equal(head.status, 200);
      assert.equal(head.body.length, 0);
      const range = await client.request(session.subtitle_url, {
        authenticated: false,
        headers: { Range: "bytes=0-5" },
      });
      assert.equal(range.status, 206);
      assert.equal(range.body.toString(), "WEBVTT");
      assert.equal(
        (
          await client.request(session.media_url, {
            authenticated: false,
            headers: { Range: "bytes=0-31" },
          })
        ).status,
        206,
      );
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
    assert.equal(
      (await client.request(session.subtitle_url, { authenticated: false })).status,
      404,
    );
  }
});
