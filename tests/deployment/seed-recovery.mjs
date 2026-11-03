import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { deploymentClient } from "./client.mjs";

for (const name of [
  "COMPOSE_TEST_URL",
  "COMPOSE_TEST_CA",
  "COMPOSE_TEST_USERNAME",
  "COMPOSE_TEST_PASSWORD",
  "SAB_TEST_URL",
  "SAB_TEST_API_KEY",
  "RECOVERY_BASELINE_PATH",
])
  assert.ok(process.env[name], `${name} is required`);
const client = await deploymentClient(process.env.COMPOSE_TEST_URL, process.env.COMPOSE_TEST_CA);
await client.login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
const discovery = await client.json("/.well-known/media-platform");
const integrations = await client.json("/api/v1/integrations");
let integration = integrations.find(
  (entry) => entry.name === "Recovery verification SABnzbd" && entry.kind === "sabnzbd",
);
if (!integration)
  integration = await client.json("/api/v1/integrations", {
    method: "POST",
    data: {
      kind: "sabnzbd",
      name: "Recovery verification SABnzbd",
      base_url: process.env.SAB_TEST_URL,
      secret: process.env.SAB_TEST_API_KEY,
    },
  });
assert.equal(
  (await client.providerOperation(`/api/v1/integrations/${integration.id}/test`)).diagnostic
    .version,
  "5.1.3",
);
const result = await client.json("/api/v1/items?query=Container%20Track");
const items = result.items.filter((entry) => entry.title === "Container Track");
assert.equal(items.length, 1);
const indexedItem = await client.json(`/api/v1/items/${items[0].id}/metadata`);
assert.equal(
  (
    await client.request(`/api/v1/items/${items[0].id}`, {
      method: "PATCH",
      data: {
        title: indexedItem.title,
        metadata: { ...indexedItem.metadata, aliases: ["Recovery Starfield", "復元星界"] },
        locked_fields: indexedItem.locked_fields,
      },
    })
  ).status,
  204,
);
const searchQuery = "Starfield recovery";
assert.deepEqual(
  (await client.json(`/api/v1/items?query=${encodeURIComponent(searchQuery)}`)).items.map(
    (entry) => entry.id,
  ),
  [items[0].id],
);
const session = await client.json("/api/v1/playback/sessions", {
  method: "POST",
  data: {
    item_id: items[0].id,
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
let checksum;
let lyrics;
try {
  lyrics = await client.json(`/api/v1/playback/sessions/${session.session_id}/lyrics`);
  assert.equal(lyrics.file_id, session.file_id);
  assert.equal(lyrics.source_fingerprint, session.source_fingerprint);
  const media = await client.request(session.media_url, { authenticated: false });
  assert.equal(media.status, 200);
  assert.equal(media.body.subarray(0, 4).toString(), "fLaC");
  checksum = createHash("sha256").update(media.body).digest("hex");
} finally {
  assert.equal(
    (await client.request(`/api/v1/playback/sessions/${session.session_id}`, { method: "DELETE" }))
      .status,
    204,
  );
}
const libraries = await client.json("/api/v1/libraries");
const television = libraries.find((library) => library.name === "Compose verification series");
assert.ok(television, "Scan the television verification library before recording recovery state");
const seriesPage = await client.json(`/api/v1/television/series?library_id=${television.id}`);
assert.equal(seriesPage.items.length, 1);
const series = seriesPage.items[0];
const seriesRoute = `/api/v1/television/series/${series.id}`;
const episodes = (await client.json(`${seriesRoute}/episodes?order=aired&season=1`)).items;
for (const episode of [episodes[0], episodes[2]]) {
  assert.equal(
    (
      await client.request(`/api/v1/television/episodes/${episode.id}/watched`, {
        method: "PUT",
        data: { watched: false },
      })
    ).status,
    204,
  );
  const item = await client.json(`/api/v1/items/${episode.versions[0].id}`);
  const reset = await client.json("/api/v1/playback/sessions", {
    method: "POST",
    data: {
      item_id: item.id,
      capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
    },
  });
  try {
    await client.json(`/api/v1/playback/sessions/${reset.session_id}/progress`, {
      method: "POST",
      data: { position: 0, duration: reset.plan.duration, sequence: 1, revision: item.revision },
    });
  } finally {
    assert.equal(
      (await client.request(`/api/v1/playback/sessions/${reset.session_id}`, { method: "DELETE" }))
        .status,
      204,
    );
  }
}
const expected = await client.json(`${seriesRoute}/expected`);
assert.equal(
  (
    await client.request(`${seriesRoute}/expected`, {
      method: "PUT",
      data: {
        revision: expected.revision,
        episodes: [
          { season: 1, number: 4, title: "Restored missing episode", air_date: "2100-01-01" },
        ],
      },
    })
  ).status,
  204,
);
const coverage = await client.json(`${seriesRoute}/episodes?order=aired&season=1`);
const order = await client.json(`${seriesRoute}/orders`, {
  method: "POST",
  data: {
    name: `Recovery ${new Date().toISOString()}`,
    revision: 0,
    entries: [
      {
        id: null,
        season: 2,
        number: 1,
        title: "Third first",
        special: false,
        episode_ids: [coverage.items[2].id],
      },
      {
        id: null,
        season: 2,
        number: 2,
        title: "Combined next",
        special: false,
        episode_ids: [coverage.items[0].id, coverage.items[1].id],
      },
      {
        id: null,
        season: 2,
        number: 3,
        title: "Missing last",
        special: false,
        episode_ids: [coverage.items[3].id],
      },
    ],
  },
});
const definition = await client.json(`/api/v1/television/orders/${order.id}`);
definition.entries[0].title = "Third restored first";
assert.equal(
  (
    await client.request(`/api/v1/television/orders/${order.id}`, {
      method: "PUT",
      data: definition,
    })
  ).status,
  204,
);
order.revision++;
assert.equal(
  (
    await client.request(`${seriesRoute}/order`, {
      method: "PUT",
      data: { basis: null, order_id: order.id },
    })
  ).status,
  204,
);
const previousQueue = await client.json("/api/v1/television/queue");
const queue = await client.json("/api/v1/television/queue", {
  method: "PUT",
  data: {
    revision: previousQueue.revision,
    series_id: series.id,
    order_id: order.id,
    order_revision: order.revision,
  },
});
const claimed = await client.json("/api/v1/television/queue/claim", {
  method: "POST",
  data: { queue_id: queue.id, revision: queue.revision },
});
const videoItem = await client.json(`/api/v1/items/${claimed.item_id}`);
const video = await client.json("/api/v1/playback/sessions", {
  method: "POST",
  data: {
    item_id: videoItem.id,
    capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
  },
});
let videoChecksum;
try {
  await client.json("/api/v1/television/queue/attach", {
    method: "POST",
    data: {
      control: { queue_id: queue.id, revision: claimed.queue.revision, lease_id: claimed.lease_id },
      playback_session_id: video.session_id,
    },
  });
  await client.json(`/api/v1/playback/sessions/${video.session_id}/progress`, {
    method: "POST",
    data: {
      position: 1.25,
      duration: video.plan.duration,
      sequence: 1,
      revision: videoItem.revision,
    },
  });
  const media = await client.request(video.media_url, { authenticated: false });
  assert.equal(media.status, 200);
  videoChecksum = createHash("sha256").update(media.body).digest("hex");
} finally {
  assert.equal(
    (await client.request(`/api/v1/playback/sessions/${video.session_id}`, { method: "DELETE" }))
      .status,
    204,
  );
}
const savedQueue = await client.json("/api/v1/television/queue");
assert.equal(savedQueue.status, "ready");
let collection = await client.json("/api/v1/collections", {
  method: "POST",
  data: { library_id: television.id, name: `Recovery ${new Date().toISOString()}` },
});
for (const target of [
  { type: "series", id: series.id },
  { type: "item", id: videoItem.id },
])
  collection = await client.json(`/api/v1/collections/${collection.id}/entries`, {
    method: "POST",
    data: { revision: collection.revision, action: { type: "add", target } },
  });
assert.equal(
  (
    await client.request("/api/v1/watchlist", {
      method: "PUT",
      data: { target: { type: "series", id: series.id }, saved: true },
    })
  ).status,
  204,
);
const savedEntries = await client.json(`/api/v1/collections/${collection.id}/entries`);
const previousSchedule = await client.json(`/api/v1/libraries/${television.id}/scan-schedule`);
const scanSchedule = await client.json(`/api/v1/libraries/${television.id}/scan-schedule`, {
  method: "PUT",
  data: { revision: previousSchedule.revision, interval_seconds: 86400 },
});
const movieLibrary = (await client.json("/api/v1/libraries")).find(
  (entry) => entry.name === "Compose verification movies",
);
assert.ok(movieLibrary);
const movie = (await client.json(`/api/v1/movies?library_id=${movieLibrary.id}`)).items.find(
  (entry) => entry.title === "Deployed Movie",
);
assert.ok(movie);
const movieRoute = `/api/v1/movies/${movie.id}`;
const movieDetail = await client.json(movieRoute);
const movieEdition = movieDetail.editions.find((entry) => entry.name === "Director's Cut");
assert.ok(movieEdition);
assert.equal(
  (
    await client.request(`${movieRoute}/edition`, {
      method: "PUT",
      data: { edition_id: movieEdition.id },
    })
  ).status,
  204,
);
const movieVersions = await client.json(`${movieRoute}/versions`);
const movieExtras = await client.json(`${movieRoute}/versions?extras=true`);
const movieVersion = movieVersions.items.find((entry) => entry.edition_id === movieEdition.id);
assert.ok(movieVersion);
const movieSession = await client.json("/api/v1/playback/sessions", {
  method: "POST",
  data: {
    item_id: movieVersion.item.id,
    file_id: movieVersion.file_id,
    expected_fingerprint: movieVersion.fingerprint,
    capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] },
  },
});
let movieChecksum;
try {
  const current = await client.json(`/api/v1/items/${movieVersion.item.id}`);
  await client.json(`/api/v1/playback/sessions/${movieSession.session_id}/progress`, {
    method: "POST",
    data: {
      position: 1.25,
      duration: movieSession.plan.duration,
      sequence: 1,
      revision: current.revision,
    },
  });
  const media = await client.request(movieSession.media_url, { authenticated: false });
  assert.equal(media.status, 200);
  movieChecksum = createHash("sha256").update(media.body).digest("hex");
  assert.equal(movieChecksum, movieVersion.fingerprint);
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
let movieCollection = await client.json("/api/v1/collections", {
  method: "POST",
  data: { library_id: movieLibrary.id, name: `Movie recovery ${new Date().toISOString()}` },
});
movieCollection = await client.json(`/api/v1/collections/${movieCollection.id}/entries`, {
  method: "POST",
  data: {
    revision: movieCollection.revision,
    action: { type: "add", target: { type: "movie", id: movie.id } },
  },
});
assert.equal(
  (
    await client.request("/api/v1/watchlist", {
      method: "PUT",
      data: { target: { type: "movie", id: movie.id }, saved: true },
    })
  ).status,
  204,
);
const movieBaseline = {
  detail: await client.json(movieRoute),
  versions: await client.json(`${movieRoute}/versions`),
  extras: movieExtras,
  file_id: movieVersion.file_id,
  checksum: movieChecksum,
  collection: await client.json(`/api/v1/collections/${movieCollection.id}/entries`),
};
await writeFile(
  process.env.RECOVERY_BASELINE_PATH,
  JSON.stringify({
    server_id: discovery.server_id,
    integration_id: integration.id,
    item_id: items[0].id,
    checksum,
    lyrics,
    catalog_search: { item_id: items[0].id, query: searchQuery, alias: "復元星界" },
    series_id: series.id,
    order_id: order.id,
    order_revision: order.revision,
    queue_id: savedQueue.id,
    queue_revision: savedQueue.revision,
    episode_ids: coverage.items.map((episode) => episode.id),
    video_item_id: videoItem.id,
    video_checksum: videoChecksum,
    collection,
    collection_entries: savedEntries.items,
    scan_schedule: scanSchedule,
    movie: movieBaseline,
  }),
  { mode: 0o600 },
);
console.log(
  "Recovery baseline recorded from TLS login, decrypted integration credentials, media, episode orders, expected coverage, a saved queue, collections, and watchlist.",
);
