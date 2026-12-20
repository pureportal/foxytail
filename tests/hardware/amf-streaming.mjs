import assert from "node:assert/strict";
import { config } from "dotenv";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import https from "node:https";
import path from "node:path";
import { promisify } from "node:util";
import { sectionFolder } from "../support/library-sections.ts";

config({ quiet: true });
assert.equal(process.platform, "win32", "This qualification requires Windows AMF hardware");
assert.equal(process.env.MEDIA_HW_ENCODER, "h264_amf");
assert.equal(process.env.E2E_ALLOW_CPU_TRANSCODE, "false");
const execute = promisify(execFile);
const { api, close, database, origin, schema } = await import("../native/start.mjs");
const directory = path.resolve("test-results/hardware-amf", schema);
await mkdir(directory, { recursive: true });
const ca = await readFile(process.env.NATIVE_TEST_TLS_CA);
const agent = new https.Agent({ ca });
async function media(address, { method = "GET", headers = {} } = {}) {
  const url = new URL(address);
  assert.equal(url.origin, origin.origin);
  return new Promise((resolve, reject) => {
    const request = https.request(url, { agent, method, headers }, (response) => {
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > 32 * 1024 * 1024) response.destroy(new Error("Oversized media response"));
        else chunks.push(chunk);
      });
      response.on("error", reject);
      response.on("end", () =>
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks),
        }),
      );
    });
    request.setTimeout(10000, () => request.destroy(new Error("Hardware media request timed out")));
    request.on("error", reject);
    request.end();
  });
}
async function until(read, accept, description) {
  const deadline = performance.now() + 30000;
  while (performance.now() < deadline) {
    const value = await read();
    if (accept(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(description);
}
const hash = async (file) =>
  createHash("sha256")
    .update(await readFile(file))
    .digest("hex");
let session;
try {
  const root = path.resolve("data", schema, "hardware");
  const folder = sectionFolder(root, "movie");
  await mkdir(folder, { recursive: true });
  const source = path.join(folder, "Hardware AMF.mp4");
  await execute(
    process.env.MEDIA_FFMPEG,
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-nostdin",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=1920x1080:rate=30",
      "-t",
      "6",
      "-pix_fmt",
      "nv12",
      "-c:v",
      "h264_amf",
      source,
    ],
    { windowsHide: true, timeout: 60000 },
  );
  const sourceSha256 = await hash(source);
  await api("/api/v1/libraries", "POST", {
    name: "Hardware",
    roots: [{ folder: root }],
  });
  const item = await until(
    async () => (await api("/api/v1/items")).items.find((item) => item.title === "Hardware AMF"),
    Boolean,
    "Hardware fixture was not scanned",
  );
  const input = {
    item_id: item.id,
    capabilities: {
      containers: ["mp4", "hls"],
      video_codecs: ["h264"],
      audio_codecs: ["aac"],
      hdr: false,
      max_width: 1280,
      max_height: 720,
      max_bitrate: 4000000,
    },
  };
  const plan = await api("/api/v1/playback-plans", "POST", input);
  assert.equal(plan.mode, "video-transcode");
  assert.equal(plan.output.width, 1280);
  assert.equal(plan.output.height, 720);
  session = await api("/api/v1/playback-sessions", "POST", input);
  assert.deepEqual(session.plan, plan);
  const playlist = await until(
    () => media(session.media_url),
    (response) => {
      assert(
        [200, 503].includes(response.status),
        "Hardware playlist failed authorization or preparation",
      );
      return response.status === 200 && response.body.toString().includes("#EXT-X-ENDLIST");
    },
    "Hardware HLS did not finish",
  );
  const manifest = playlist.body.toString();
  const init = manifest.match(/#EXT-X-MAP:URI="([^"]+)"/)?.[1];
  assert(init);
  const resources = [
    init,
    ...manifest.split(/\r?\n/).filter((line) => line && !line.startsWith("#")),
  ].map((resource) => new URL(resource, session.media_url));
  assert(resources.length >= 2);
  for (const resource of resources) {
    assert.equal(resource.origin, origin.origin);
    assert(
      resource.searchParams.get("ticket") === new URL(session.media_url).searchParams.get("ticket"),
      "Child media must retain the current session ticket",
    );
    assert(resource.pathname.startsWith(`/api/v1/playback/sessions/${session.session_id}/hls/`));
  }
  const parts = [];
  for (const resource of resources) {
    const response = await media(resource);
    assert.equal(response.status, 200);
    assert(response.body.length > 0);
    parts.push(response.body);
  }
  const output = path.join(directory, "delivered.mp4");
  await writeFile(output, Buffer.concat(parts));
  const probe = JSON.parse(
    (
      await execute(
        process.env.MEDIA_FFPROBE,
        ["-v", "error", "-count_frames", "-show_streams", "-of", "json", output],
        { windowsHide: true, timeout: 30000, maxBuffer: 1024 * 1024 },
      )
    ).stdout,
  );
  const video = probe.streams.find((stream) => stream.codec_type === "video");
  assert.equal(video?.codec_name, "h264");
  assert.equal(video.width, 1280);
  assert.equal(video.height, 720);
  assert.equal(Number(video.nb_read_frames), 180);
  const head = await media(resources[1], { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(Number(head.headers["content-length"]), parts[1].length);
  assert.equal(head.body.length, 0);
  const range = await media(resources[1], { headers: { Range: "bytes=0-63" } });
  assert.equal(range.status, 206);
  assert.deepEqual(range.body, parts[1].subarray(0, 64));
  const invalid = new URL(resources[1]);
  invalid.searchParams.set("ticket", "invalid");
  assert.equal((await media(invalid)).status, 404);
  const artifact = await until(
    async () => {
      const row = (
        await database.query(
          `SELECT a.id,a.state,a.error_code,a.bytes,a.engine_signature FROM "${schema}".playback_artifacts a JOIN "${schema}".playback_sessions p ON p.artifact_id=a.id WHERE p.id=$1`,
          [session.session_id],
        )
      ).rows[0];
      assert(row && row.state !== "failed", "Hardware artifact failed finalization");
      return row;
    },
    (row) => row.state === "ready",
    "Hardware artifact did not finalize",
  );
  assert.equal(artifact.state, "ready");
  assert.equal(artifact.error_code, null);
  assert(artifact.bytes > 0);
  assert.equal(await hash(source), sourceSha256);
  await copyFile(source, path.join(directory, "source.mp4"));
  await api(`/api/v1/playback-sessions/${session.session_id}`, "DELETE");
  assert.equal((await media(session.media_url)).status, 404);
  assert.equal((await media(resources[1])).status, 404);
  const executable = path.resolve(
    process.env.CARGO_TARGET_DIR ?? "target",
    "debug",
    "media-server.exe",
  );
  const record = {
    recordedAt: new Date().toISOString(),
    schema,
    encoder: "h264_amf",
    cpuConversionEnabled: false,
    trustedTls: true,
    executableSha256: await hash(executable),
    ffmpegSha256: await hash(process.env.MEDIA_FFMPEG),
    sourceSha256,
    outputSha256: await hash(output),
    sourceUnchanged: true,
    plan,
    output: {
      codec: video.codec_name,
      width: video.width,
      height: video.height,
      frames: Number(video.nb_read_frames),
    },
    artifact,
    childTicketsBound: true,
    headAndRange: true,
    invalidTicketRejected: true,
    cancellationRevokedManifestAndChild: true,
    performanceQualified: false,
    hdrQualified: false,
    physicalClientQualified: false,
  };
  await writeFile(path.join(directory, "evidence.json"), JSON.stringify(record, null, 2) + "\n");
  process.stdout.write(
    `AMF API streaming passed: ${schema}; 180 authorized 720p frames with CPU conversion disabled.\n`,
  );
} finally {
  agent.destroy();
  await close();
}
