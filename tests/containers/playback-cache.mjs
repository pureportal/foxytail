import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { containerSectionFolder } from "../support/library-sections.ts";
import { withCacheContainers } from "./cache-fixture.mjs";
import { verifyMetadataOperations } from "./metadata-operations.mjs";
import { verifyDownloadSubmissions } from "./download-submissions.mjs";
import { verifyPermissionScope } from "./permissions.mjs";

await withCacheContainers(
  async ({
    run,
    image,
    schema,
    output,
    db,
    docker,
    hostPath,
    movieFile,
    binaryFile,
    request,
    route,
    api,
    until,
    artifact,
    workerName,
  }) => {
    const music = await api("/api/v1/libraries", "POST", {
      name: "Container cache audio",
      roots: [{ folder: "/data/music" }],
    });
    const items = async (id) => (await api(`/api/v1/items?libraryId=${id}`)).items;
    await until(async () => (await items(music.id)).length === 1);
    const track = (await items(music.id))[0];
    const audioBody = {
      item_id: track.id,
      music_only: true,
      capabilities: { containers: ["mp4"], audio_codecs: ["aac"], video_codecs: [] },
    };
    const first = await api("/api/v1/playback-sessions", "POST", audioBody);
    assert.equal(first.plan.mode, "audio-transcode");
    await until(async () => (await request(route(first.media_url), "HEAD")).status === 200);
    const firstArtifact = await artifact(first);
    const initRoute = route(first.media_url).replace("index.m3u8", "init.mp4");
    const init = await request(initRoute);
    assert.equal(init.status, 200);
    const head = await request(initRoute, "HEAD");
    assert.equal(head.status, 200);
    assert.equal(Number(head.headers["content-length"]), init.body.length);
    const range = await request(initRoute, "GET", undefined, { Range: "bytes=0-31" });
    assert.equal(range.status, 206);
    assert.deepEqual(range.body, init.body.subarray(0, 32));
    const second = await api("/api/v1/playback-sessions", "POST", audioBody);
    assert.equal((await artifact(second)).id, firstArtifact.id);
    assert.equal((await artifact(second)).generation, firstArtifact.generation);
    const cancelled = await request(`/api/v1/playback-sessions/${first.session_id}`, "DELETE");
    assert.equal(cancelled.status, 204);
    assert.equal((await request(route(first.media_url))).status, 404);
    const manifest = await request(route(second.media_url));
    assert.equal(manifest.status, 200);
    assert(manifest.body.toString().includes(new URL(second.media_url).searchParams.get("ticket")));
    assert(!manifest.body.toString().includes(new URL(first.media_url).searchParams.get("ticket")));
    await docker("cp", `${workerName}:/usr/local/bin/ffmpeg`, await hostPath(binaryFile));
    const pipeline = Buffer.concat(
      await Promise.all(
        [
          "crates/server/src/playback/cache/generation.rs",
          "crates/server/src/playback/subtitles.rs",
          "crates/server/src/playback/planner.rs",
          "crates/server/src/hardware.rs",
          "crates/server/src/media/subtitles/webvtt.rs",
          "crates/server/src/media/file_revision.rs",
          "crates/server/src/media/input.rs",
        ].map((file) => readFile(file)),
      ),
    );
    const encoderVersion = Buffer.from(
      await docker("exec", workerName, "sh", "-c", "ffmpeg -version | base64 -w0"),
      "base64",
    );
    const baseSignature = createHash("sha256")
      .update(await readFile(binaryFile))
      .update(encoderVersion)
      .update(createHash("sha256").update(pipeline).digest("hex"))
      .digest("hex");
    const expectedSignature = createHash("sha256")
      .update(JSON.stringify([baseSignature, null]))
      .digest("hex");
    assert.equal(
      firstArtifact.engine_signature,
      expectedSignature,
      "Production image must bind the current pipeline and exact encoder",
    );
    const server = (await api("/.well-known/media-platform")).server_id;
    const internal = (record) => `/data/cache/${server}/${record.id}/${record.generation}`;
    const probe = JSON.parse(
      await docker(
        "exec",
        workerName,
        "ffprobe",
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-show_streams",
        "-of",
        "json",
        `${internal(firstArtifact)}/index.m3u8`,
      ),
    );
    assert.equal(probe.streams[0].codec_name, "aac");
    const corrupt = `touch -r '${internal(firstArtifact)}/init.mp4' /tmp/cache-revision-time && printf X | dd of='${internal(firstArtifact)}/init.mp4' bs=1 conv=notrunc status=none && touch -r /tmp/cache-revision-time '${internal(firstArtifact)}/init.mp4'`;
    await docker(
      "exec",
      workerName,
      "sh",
      "-c",
      `echo ${Buffer.from(corrupt).toString("base64")} | base64 -d | sh`,
    );
    const secondInit = route(second.media_url).replace("index.m3u8", "init.mp4");
    assert.equal((await request(secondInit, "HEAD")).status, 503);
    await until(async () => (await request(secondInit, "HEAD")).status === 200);
    assert.notEqual((await artifact(second)).generation, firstArtifact.generation);
    assert.deepEqual((await request(secondInit)).body, init.body);
    const movies = await api("/api/v1/libraries", "POST", {
      name: "Container cache video",
      roots: [{ folder: "/data/movies" }],
    });
    const scan = await api(`/api/v1/libraries/${movies.id}/scan`, "POST");
    await until(async () => {
      const job = (await api("/api/v1/worker-jobs")).find((job) => job.id === scan.job_id);
      assert.notEqual(job?.state, "failed");
      return job?.state === "done";
    });
    assert.equal((await items(movies.id)).length, 1);
    const movie = (await items(movies.id))[0];
    const metadataChecks = await verifyMetadataOperations(
      { api, request, db, schema, until },
      movie.id,
    );
    const videoBody = {
      item_id: movie.id,
      capabilities: { containers: ["mp4"], video_codecs: ["h264"], audio_codecs: ["aac"] },
    };
    const remux = await api("/api/v1/playback-sessions", "POST", videoBody);
    assert.equal(remux.plan.mode, "remux");
    await until(async () => (await request(route(remux.media_url), "HEAD")).status === 200);
    const videoArtifact = await artifact(remux);
    const videoProbe = JSON.parse(
      await docker(
        "exec",
        workerName,
        "ffprobe",
        "-v",
        "error",
        "-protocol_whitelist",
        "file,pipe",
        "-show_streams",
        "-of",
        "json",
        `${internal(videoArtifact)}/index.m3u8`,
      ),
    );
    assert.equal(
      videoProbe.streams.find((stream) => stream.codec_type === "video").codec_name,
      "h264",
    );
    const mismatched = await api("/api/v1/playback-sessions", "POST", {
      ...videoBody,
      capabilities: { ...videoBody.capabilities, max_width: 64, max_height: 36 },
    });
    await until(async () => (await request(route(mismatched.media_url), "HEAD")).status === 422);
    const mismatch = await request(route(mismatched.media_url));
    assert.equal(JSON.parse(mismatch.body).error, "encoder_version_mismatch");
    assert.equal(Number((await artifact(mismatched)).bytes), 0);
    await db.query(
      `UPDATE "${schema}".playback_artifacts SET accessed_at=now()-interval '2 minutes'`,
    );
    await new Promise((resolve) => setTimeout(resolve, 7000));
    assert.equal((await request(secondInit)).status, 200);
    assert.equal((await request(route(remux.media_url))).status, 200);
    for (const session of [second, remux, mismatched])
      assert.equal(
        (await request(`/api/v1/playback-sessions/${session.session_id}`, "DELETE")).status,
        204,
      );
    await db.query(
      `UPDATE "${schema}".playback_artifacts SET accessed_at=now()-interval '2 minutes'`,
    );
    await until(
      async () =>
        Number(
          (await db.query(`SELECT count(*) FROM "${schema}".playback_artifacts`)).rows[0].count,
        ) === 0,
    );
    const movieHash = (
      await docker(
        "exec",
        workerName,
        "sha256sum",
        `${containerSectionFolder("/data/movies", "movie")}/Film.mkv`,
      )
    )
      .trim()
      .split(/\s+/)[0];
    assert.equal(
      movieHash,
      createHash("sha256")
        .update(await readFile(movieFile))
        .digest("hex"),
    );
    const submissionChecks = await verifyDownloadSubmissions({ api, request, db, schema, until });
    const permissionChecks = await verifyPermissionScope({
      api,
      request,
      route,
      until,
      library: music.id,
      item: track.id,
    });
    const logs = await docker("logs", workerName);
    assert(!logs.includes("/data/music"));
    assert(!logs.includes("/data/movies"));
    assert(!logs.includes("Container cache"));
    await writeFile(
      path.join(output, `container-cache-${run}.json`),
      JSON.stringify(
        {
          imageId: image,
          pipelineSha256: createHash("sha256").update(pipeline).digest("hex"),
          trustedTls: true,
          apiCacheReadOnly: true,
          mediaReadOnly: true,
          sharedAudio: true,
          videoRemux: true,
          headAndRange: true,
          currentPipelineAndEncoder: true,
          indirectInputsRejected: true,
          changedCacheRepair: true,
          encoderPolicyMismatchRejected: true,
          activeEvictionProtection: true,
          inactiveOutputRemoved: true,
          originalsPreserved: true,
          privateDiagnostics: true,
          ...metadataChecks,
          ...submissionChecks,
          ...permissionChecks,
        },
        null,
        2,
      ),
    );
  },
);
console.log("Container cache verification passed.");
