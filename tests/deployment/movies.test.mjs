import assert from "node:assert/strict";
import test from "node:test";
import { createHash } from "node:crypto";
import { deploymentClient } from "./client.mjs";

test("deployed canonical movie versions, chapters, edition preference and playback retain source identity", async () => {
  for (const name of [
    "COMPOSE_TEST_URL",
    "COMPOSE_TEST_CA",
    "COMPOSE_TEST_USERNAME",
    "COMPOSE_TEST_PASSWORD",
    "COMPOSE_TEST_MOVIE_ROOT",
  ])
    assert.ok(process.env[name], `${name} is required`);
  const client = await deploymentClient(process.env.COMPOSE_TEST_URL, process.env.COMPOSE_TEST_CA);
  await client.login(process.env.COMPOSE_TEST_USERNAME, process.env.COMPOSE_TEST_PASSWORD);
  let library = (await client.json("/api/v1/libraries")).find(
    (entry) => entry.name === "Compose verification movies",
  );
  if (!library)
    library = await client.json("/api/v1/libraries", {
      method: "POST",
      data: {
        name: "Compose verification movies",
        folders: [{ kind: "movie", path: process.env.COMPOSE_TEST_MOVIE_ROOT }],
      },
    });
  await client.json(`/api/v1/libraries/${library.id}/scan`, { method: "POST" });
  let movie;
  for (let attempt = 0; attempt < 80; attempt++) {
    movie = (await client.json(`/api/v1/movies?library_id=${library.id}`)).items.find(
      (entry) => entry.title === "Deployed Movie",
    );
    if (movie?.version_count === 3) break;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  assert.equal(movie?.version_count, 3);
  assert.equal(movie.edition_count, 2);
  const route = `/api/v1/movies/${movie.id}`;
  const detail = await client.json(route);
  assert.equal(detail.extra_count, 1);
  const edition = detail.editions.find((entry) => entry.name === "Director's Cut");
  assert.ok(edition);
  const versions = await client.json(`${route}/versions?edition_id=${edition.id}`);
  assert.equal(versions.items.length, 1);
  const version = versions.items[0];
  assert.deepEqual(
    version.chapters.map((chapter) => [chapter.start, chapter.title]),
    [
      [0, "Opening"],
      [3, "Ending"],
    ],
  );
  assert.match(version.fingerprint, /^[a-f0-9]{64}$/);
  assert.equal(
    (await client.request(`${route}/edition`, { method: "PUT", data: { edition_id: edition.id } }))
      .status,
    204,
  );
  const capabilities = { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: [] };
  assert.equal(
    (
      await client.request(`${route}/playback`, {
        method: "POST",
        data: { file_id: version.file_id, expected_fingerprint: "0".repeat(64), capabilities },
      })
    ).status,
    409,
  );
  const playback = await client.json(`${route}/playback`, {
    method: "POST",
    data: {
      capabilities,
      file_id: version.file_id,
      expected_fingerprint: version.fingerprint,
      start_at: 3,
    },
  });
  assert.equal(playback.position, 3);
  assert.equal(playback.plan.mode, "direct");
  const session = await client.json("/api/v1/playback/sessions", {
    method: "POST",
    data: {
      item_id: version.item.id,
      file_id: version.file_id,
      expected_fingerprint: version.fingerprint,
      capabilities,
    },
  });
  try {
    assert.equal(session.source_fingerprint, version.fingerprint);
    const media = await client.request(session.media_url, { authenticated: false });
    assert.equal(media.status, 200);
    assert.equal(createHash("sha256").update(media.body).digest("hex"), version.fingerprint);
    const range = await client.request(session.media_url, {
      authenticated: false,
      headers: { Range: "bytes=0-15" },
    });
    assert.equal(range.status, 206);
    assert.deepEqual(range.body, media.body.subarray(0, 16));
    const item = await client.json(`/api/v1/items/${version.item.id}`);
    await client.json(`/api/v1/playback/sessions/${session.session_id}/progress`, {
      method: "POST",
      data: {
        position: 1.25,
        duration: session.plan.duration,
        sequence: 1,
        revision: item.revision,
      },
    });
    assert.equal(
      (await client.json(`${route}/playback`, { method: "POST", data: { capabilities } })).position,
      1.25,
    );
    const choices = await client.json(`/api/v1/collections/choices?library_id=${library.id}`);
    const works = choices.items.filter((choice) => choice.target.type === "movie");
    assert.equal(works.length, 1);
    assert.deepEqual(works[0].target, { type: "movie", id: movie.id });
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
  assert.equal((await client.request(session.media_url, { authenticated: false })).status, 404);
});
