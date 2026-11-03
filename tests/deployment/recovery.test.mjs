import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("restored application preserves identity, accounts, integration secrets, catalog, and media", async () => {
  for (const name of [
    "COMPOSE_TEST_URL",
    "COMPOSE_TEST_CA",
    "COMPOSE_TEST_USERNAME",
    "COMPOSE_TEST_PASSWORD",
    "RECOVERY_BASELINE_PATH",
  ])
    assert.ok(process.env[name], `${name} is required`);
  const baseline = JSON.parse(await readFile(process.env.RECOVERY_BASELINE_PATH, "utf8"));
  const client = await deploymentClient(process.env.COMPOSE_TEST_URL, process.env.COMPOSE_TEST_CA);
  assert.equal((await client.request("/health/ready", { authenticated: false })).status, 200);
  assert.match((await client.request("/", { authenticated: false })).body.toString(), /\/assets\//);
  const discovery = await client.json("/.well-known/media-platform");
  assert.equal(discovery.server_id, baseline.server_id);
  const identity = await client.login(
    process.env.COMPOSE_TEST_USERNAME,
    process.env.COMPOSE_TEST_PASSWORD,
  );
  assert.equal(identity.admin, true);
  for (const query of [baseline.catalog_search.query, baseline.catalog_search.alias]) {
    const page = await client.json(`/api/v1/items?query=${encodeURIComponent(query)}`);
    assert.deepEqual(
      page.items.map((item) => item.id),
      [baseline.catalog_search.item_id],
    );
    assert.equal(page.next_cursor, null);
  }
  const movie = baseline.movie;
  const movieRoute = `/api/v1/movies/${movie.detail.movie.id}`;
  assert.deepEqual(await client.json(movieRoute), movie.detail);
  assert.deepEqual(await client.json(`${movieRoute}/versions`), movie.versions);
  assert.deepEqual(await client.json(`${movieRoute}/versions?extras=true`), movie.extras);
  assert.deepEqual(
    await client.json(`/api/v1/collections/${movie.collection.collection.id}/entries`),
    movie.collection,
  );
  assert.ok(
    (await client.json(`/api/v1/watchlist?library_id=${movie.detail.movie.library_id}`)).items.some(
      (entry) =>
        entry.choice.target.type === "movie" && entry.choice.target.id === movie.detail.movie.id,
    ),
  );
  const moviePlayback = await client.json(`${movieRoute}/playback`, {
    method: "POST",
    data: { capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] } },
  });
  assert.equal(moviePlayback.position, 1.25);
  assert.equal(moviePlayback.version.file_id, movie.file_id);
  const movieSession = await client.json("/api/v1/playback/sessions", {
    method: "POST",
    data: {
      item_id: moviePlayback.version.item.id,
      file_id: movie.file_id,
      expected_fingerprint: moviePlayback.version.fingerprint,
      capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
    },
  });
  try {
    assert.equal(movieSession.source_fingerprint, moviePlayback.version.fingerprint);
    const media = await client.request(movieSession.media_url, { authenticated: false });
    assert.equal(media.status, 200);
    assert.equal(createHash("sha256").update(media.body).digest("hex"), movie.checksum);
  } finally {
    assert.equal(
      (
        await client.request(`/api/v1/playback/sessions/${movieSession.session_id}`, {
          method: "DELETE",
        })
      ).status,
      204,
    );
  }
  const collection = await client.json(`/api/v1/collections/${baseline.collection.id}/entries`);
  assert.deepEqual(collection.collection, baseline.collection);
  assert.deepEqual(collection.items, baseline.collection_entries);
  assert.deepEqual(
    await client.json(`/api/v1/libraries/${baseline.collection.library_id}/scan-schedule`),
    baseline.scan_schedule,
  );
  const watchlist = await client.json(
    `/api/v1/watchlist?library_id=${baseline.collection.library_id}`,
  );
  assert.ok(
    watchlist.items.some(
      (entry) =>
        entry.choice.target.type === "series" && entry.choice.target.id === baseline.series_id,
    ),
  );
  assert.equal(
    (await client.providerOperation(`/api/v1/integrations/${baseline.integration_id}/test`))
      .diagnostic.version,
    "5.1.3",
  );
  const item = await client.json(`/api/v1/items/${baseline.item_id}`);
  assert.equal(item.title, "Container Track");
  const session = await client.json("/api/v1/playback/sessions", {
    method: "POST",
    data: {
      item_id: baseline.item_id,
      capabilities: {
        containers: ["flac"],
        video_codecs: [],
        audio_codecs: ["flac"],
        hdr: false,
        max_bitrate: 0,
        max_width: 1920,
        max_height: 1080,
      },
    },
  });
  try {
    const media = await client.request(session.media_url, { authenticated: false });
    assert.equal(media.status, 200);
    assert.equal(createHash("sha256").update(media.body).digest("hex"), baseline.checksum);
    assert.deepEqual(
      await client.json(`/api/v1/playback/sessions/${session.session_id}/lyrics`),
      baseline.lyrics,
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
  const series = await client.json(`/api/v1/television/series/${baseline.series_id}`);
  assert.equal(series.series.episode_count, 4);
  assert.equal(series.selected_order.order_id, baseline.order_id);
  const order = await client.json(`/api/v1/television/orders/${baseline.order_id}`);
  assert.equal(order.revision, baseline.order_revision);
  assert.deepEqual(
    order.entries.map((entry) => entry.episode_ids),
    [
      [baseline.episode_ids[2]],
      [baseline.episode_ids[0], baseline.episode_ids[1]],
      [baseline.episode_ids[3]],
    ],
  );
  const expected = await client.json(`/api/v1/television/series/${baseline.series_id}/expected`);
  assert.equal(expected.episodes[0].title, "Restored missing episode");
  assert.equal(expected.episodes[0].air_date, "2100-01-01");
  const history = await client.json(`/api/v1/television/orders/${baseline.order_id}/history`);
  assert.ok(history.items.length > 0);
  const queue = await client.json("/api/v1/television/queue");
  assert.equal(queue.id, baseline.queue_id);
  assert.equal(queue.revision, baseline.queue_revision);
  assert.equal(queue.position, 0);
  assert.equal(queue.status, "ready");
  const videoItem = await client.json(`/api/v1/items/${baseline.video_item_id}`);
  assert.equal(videoItem.position, 1.25);
  let playback = await client.json("/api/v1/television/queue/claim", {
    method: "POST",
    data: { queue_id: queue.id, revision: queue.revision },
  });
  const control = () => ({
    queue_id: playback.queue.id,
    revision: playback.queue.revision,
    lease_id: playback.lease_id,
  });
  for (const number of [1, 4]) {
    const current = await client.json(`/api/v1/items/${playback.item_id}`);
    const video = await client.json("/api/v1/playback/sessions", {
      method: "POST",
      data: {
        item_id: current.id,
        capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
      },
    });
    try {
      if (number === 1) {
        const media = await client.request(video.media_url, { authenticated: false });
        assert.equal(media.status, 200);
        assert.equal(
          createHash("sha256").update(media.body).digest("hex"),
          baseline.video_checksum,
        );
      }
      playback.queue = await client.json("/api/v1/television/queue/attach", {
        method: "POST",
        data: { control: control(), playback_session_id: video.session_id },
      });
      await client.json(`/api/v1/playback/sessions/${video.session_id}/progress`, {
        method: "POST",
        data: {
          position: video.plan.duration,
          duration: video.plan.duration,
          sequence: 1,
          revision: current.revision,
        },
      });
      playback = await client.json("/api/v1/television/queue/navigate", {
        method: "POST",
        data: { control: control(), direction: 1, completed: true },
      });
      assert.equal(playback.queue.current.number, number);
      assert.equal((await client.request(video.media_url, { authenticated: false })).status, 404);
    } finally {
      assert.equal(
        (
          await client.request(`/api/v1/playback/sessions/${video.session_id}`, {
            method: "DELETE",
          })
        ).status,
        204,
      );
    }
  }
  assert.equal(playback.queue.status, "blocked");
  assert.equal(playback.queue.position, 3);
  assert.equal(playback.item_id, null);
  assert.equal(playback.queue.current.title, "Restored missing episode");
});
