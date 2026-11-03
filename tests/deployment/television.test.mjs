import assert from "node:assert/strict";
import test from "node:test";
import { deploymentClient } from "./client.mjs";

test("deployed television projection, next-up and scoped original video", async () => {
  for (const name of [
    "COMPOSE_TEST_URL",
    "COMPOSE_TEST_CA",
    "COMPOSE_TEST_USERNAME",
    "COMPOSE_TEST_PASSWORD",
    "COMPOSE_TEST_SERIES_ROOT",
  ])
    assert.ok(process.env[name], `${name} is required`);
  const { request, json, login } = await deploymentClient(
    process.env.COMPOSE_TEST_URL,
    process.env.COMPOSE_TEST_CA,
  );
  await login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  const libraries = await json("/api/v1/libraries");
  const library =
    libraries.find(
      (entry) => entry.name === "Compose verification series" && entry.kinds.includes("series"),
    ) ??
    (await json("/api/v1/libraries", {
      method: "POST",
      data: {
        name: "Compose verification series",
        managed: false,
        folders: [{ kind: "series", path: process.env.COMPOSE_TEST_SERIES_ROOT }],
      },
    }));
  const scan = await json(`/api/v1/libraries/${library.id}/scan`, { method: "POST" });
  let complete = false;
  for (let attempt = 0; attempt < 60; attempt++) {
    const job = (await json("/api/v1/jobs")).find((job) => job.id === scan.job_id);
    assert.notEqual(job?.state, "failed");
    if (job?.state === "done") {
      complete = true;
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  assert.ok(complete, "The container scan did not finish");
  let list = await json(`/api/v1/television/series?library_id=${library.id}`);
  assert.equal(list.items.length, 1);
  const route = `/api/v1/television/series/${list.items[0].id}`;
  const initialCatalog = await json(`${route}/expected`);
  assert.equal(
    (
      await request(`${route}/expected`, {
        method: "PUT",
        data: {
          revision: initialCatalog.revision,
          episodes: [
            { season: 1, number: 4, title: "Initial container episode", air_date: "2100-01-01" },
          ],
        },
      })
    ).status,
    204,
  );
  list = await json(`/api/v1/television/series?library_id=${library.id}`);
  assert.equal(list.items[0].episode_count, 4);
  assert.equal(list.items[0].available_count, 3);
  assert.equal(
    (await request(`${route}/order`, { method: "PUT", data: { basis: "aired", order_id: null } }))
      .status,
    204,
  );
  const episodes = await json(`${route}/episodes?season=1`);
  assert.deepEqual(
    episodes.items.map((episode) => episode.number),
    [1, 2, 3, 4],
  );
  assert.equal(episodes.items[0].versions[0].id, episodes.items[1].versions[0].id);
  async function resetEpisodes() {
    for (const episode of [episodes.items[0], episodes.items[2]]) {
      assert.equal(
        (
          await request(`/api/v1/television/episodes/${episode.id}/watched`, {
            method: "PUT",
            data: { watched: false },
          })
        ).status,
        204,
      );
      const item = await json(`/api/v1/items/${episode.versions[0].id}`);
      const reset = await json("/api/v1/playback/sessions", {
        method: "POST",
        data: {
          item_id: item.id,
          capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
        },
      });
      try {
        await json(`/api/v1/playback/sessions/${reset.session_id}/progress`, {
          method: "POST",
          data: {
            position: 0,
            duration: reset.plan.duration,
            sequence: 1,
            revision: item.revision,
          },
        });
      } finally {
        assert.equal(
          (await request(`/api/v1/playback/sessions/${reset.session_id}`, { method: "DELETE" }))
            .status,
          204,
        );
      }
    }
  }
  await resetEpisodes();
  const first = await json(`${route}/next`);
  assert.equal(first.episode.number, 1);
  assert.equal(
    (
      await request(`/api/v1/television/episodes/${first.episode.id}/watched`, {
        method: "PUT",
        data: { watched: true },
      })
    ).status,
    204,
  );
  const next = await json(`${route}/next`);
  assert.equal(next.episode.number, 3);
  const session = await json("/api/v1/playback/sessions", {
    method: "POST",
    data: {
      item_id: next.item_id,
      capabilities: {
        containers: ["mp4"],
        video_codecs: ["h264"],
        audio_codecs: [],
        subtitle_codecs: [],
        hdr: false,
        max_height: 2160,
      },
    },
  });
  try {
    const range = await request(session.media_url, {
      authenticated: false,
      headers: { Range: "bytes=0-31" },
    });
    assert.equal(range.status, 206);
    assert.equal(range.body.length, 32);
    assert.ok(range.body.includes(Buffer.from("ftyp")));
    assert.match(range.headers["cache-control"], /no-store/);
  } finally {
    assert.equal(
      (await request(`/api/v1/playback/sessions/${session.session_id}`, { method: "DELETE" }))
        .status,
      204,
    );
    assert.equal(
      (
        await request(`/api/v1/television/episodes/${first.episode.id}/watched`, {
          method: "PUT",
          data: { watched: false },
        })
      ).status,
      204,
    );
  }
  assert.equal((await request(session.media_url, { authenticated: false })).status, 404);
  const entry = (number, members) => ({
    id: null,
    season: 2,
    number,
    title: null,
    special: false,
    episode_ids: members,
  });
  const desired = {
    name: "Compose story",
    revision: 0,
    entries: [
      entry(1, [episodes.items[2].id]),
      entry(2, [episodes.items[0].id, episodes.items[1].id]),
    ],
  };
  const existing = (await json(`${route}/orders`)).find((order) => order.name === desired.name);
  const order = existing ?? (await json(`${route}/orders`, { method: "POST", data: desired }));
  if (existing) {
    const current = await json(`/api/v1/television/orders/${order.id}`);
    desired.revision = current.revision;
    desired.entries.forEach((entry, index) => {
      entry.id = current.entries[index]?.id ?? null;
    });
    assert.equal(
      (await request(`/api/v1/television/orders/${order.id}`, { method: "PUT", data: desired }))
        .status,
      204,
    );
  }
  try {
    assert.equal(
      (
        await request(`${route}/order`, {
          method: "PUT",
          data: { basis: null, order_id: order.id },
        })
      ).status,
      204,
    );
    const custom = await json(`${route}/episodes`);
    assert.equal(custom.items[0].id, episodes.items[2].id);
    assert.equal(custom.items[1].display_number, 2);
    assert.equal(custom.items[2].display_number, 2);
    const expected = await json(`${route}/expected`);
    assert.equal(
      (
        await request(`${route}/expected`, {
          method: "PUT",
          data: {
            revision: expected.revision,
            episodes: [
              {
                season: 1,
                number: 4,
                absolute_number: null,
                title: "Expected container episode",
                air_date: "2100-01-01",
              },
            ],
          },
        })
      ).status,
      204,
    );
    const coverage = await json(route);
    assert.equal(coverage.series.episode_count, 4);
    assert.equal(coverage.series.available_count, 3);
    const savedQueue = await json("/api/v1/television/queue");
    const queue = await json("/api/v1/television/queue", {
      method: "PUT",
      data: { revision: savedQueue.revision, series_id: list.items[0].id, order: "aired" },
    });
    assert.equal(queue.total, 4);
    assert.equal(queue.current.number, 1);
    let playback = await json("/api/v1/television/queue/claim", {
      method: "POST",
      data: { queue_id: queue.id, revision: queue.revision },
    });
    const control = () => ({
      queue_id: playback.queue.id,
      revision: playback.queue.revision,
      lease_id: playback.lease_id,
    });
    const queuedSession = await json("/api/v1/playback/sessions", {
      method: "POST",
      data: {
        item_id: playback.item_id,
        capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
      },
    });
    playback.queue = await json("/api/v1/television/queue/attach", {
      method: "POST",
      data: { control: control(), playback_session_id: queuedSession.session_id },
    });
    assert.equal(playback.queue.status, "playing");
    const queuedRange = await request(queuedSession.media_url, {
      authenticated: false,
      headers: { Range: "bytes=0-31" },
    });
    assert.equal(queuedRange.status, 206);
    assert.ok(queuedRange.body.includes(Buffer.from("ftyp")));
    assert.equal(
      (
        await request("/api/v1/television/queue/navigate", {
          method: "POST",
          data: { control: control(), direction: 1, completed: true },
        })
      ).status,
      409,
    );
    const previousControl = control();
    for (const number of [3, 4]) {
      const playing =
        number === 3
          ? queuedSession
          : await json("/api/v1/playback/sessions", {
              method: "POST",
              data: {
                item_id: playback.item_id,
                capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
              },
            });
      if (number === 4)
        playback.queue = await json("/api/v1/television/queue/attach", {
          method: "POST",
          data: { control: control(), playback_session_id: playing.session_id },
        });
      const item = await json(`/api/v1/items/${playback.item_id}`);
      assert.ok(Number.isFinite(playing.plan.duration) && playing.plan.duration > 0);
      await json(`/api/v1/playback/sessions/${playing.session_id}/progress`, {
        method: "POST",
        data: {
          position: playing.plan.duration,
          duration: playing.plan.duration,
          sequence: 1,
          revision: item.revision,
        },
      });
      playback = await json("/api/v1/television/queue/navigate", {
        method: "POST",
        data: { control: control(), direction: 1, completed: true },
      });
      assert.equal(playback.queue.current.number, number);
    }
    assert.equal(playback.queue.status, "blocked");
    assert.equal(playback.item_id, null);
    assert.equal((await request(queuedSession.media_url, { authenticated: false })).status, 404);
    assert.equal(
      (
        await request("/api/v1/television/queue/navigate", {
          method: "POST",
          data: { control: previousControl, direction: 1, completed: false },
        })
      ).status,
      409,
    );
    const persisted = await json("/api/v1/television/queue");
    assert.equal(persisted.position, 3);
    assert.equal(persisted.reason, "episode_unavailable");
    assert.equal(
      (await json(`${route}/episodes?season=1&order=aired`)).items.filter(
        (episode) => episode.watched,
      ).length,
      3,
    );
    assert.equal(
      (
        await request(`${route}/expected`, {
          method: "PUT",
          data: { revision: expected.revision, episodes: [] },
        })
      ).status,
      409,
    );
  } finally {
    await resetEpisodes();
    assert.equal(
      (await request(`${route}/order`, { method: "PUT", data: { basis: "aired", order_id: null } }))
        .status,
      204,
    );
    const expected = await json(`${route}/expected`);
    assert.equal(
      (
        await request(`${route}/expected`, {
          method: "PUT",
          data: { revision: expected.revision, episodes: [] },
        })
      ).status,
      204,
    );
  }
});
