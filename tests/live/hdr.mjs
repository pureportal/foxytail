import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { promisify } from "node:util";
import { expect } from "@playwright/test";
import { withLiveSession } from "./session.mjs";

const execute = promisify(execFile);
const directory = "test-results/hdr-sdr-playback";
await mkdir(directory, { recursive: true });
await withLiveSession(async ({ db, api }) => {
  const source = (
    await db.query(
      "SELECT i.id,i.title,f.path,f.probe,f.id file_id FROM items i JOIN media_files f ON f.item_id=i.id WHERE f.available AND EXISTS(SELECT 1 FROM jsonb_array_elements(f.probe->'streams') s WHERE s->>'color_transfer' IN ('smpte2084','arib-std-b67')) ORDER BY (f.probe->'format'->>'duration')::numeric LIMIT 1",
    )
  ).rows[0];
  assert(source, "A real HDR source must be available");
  const before = await stat(source.path);
  const session = await api("/api/v1/playback/sessions", {
    item_id: source.id,
    file_id: source.file_id,
    capabilities: {
      containers: ["mp4"],
      video_codecs: ["h264", "hevc"],
      audio_codecs: ["aac"],
      hdr: false,
      max_bitrate: 0,
      max_width: 1920,
      max_height: 1080,
    },
  });
  try {
    assert.equal(session.plan.mode, "video-transcode");
    assert(session.plan.reason_codes.includes("HDR_TONE_MAPPING"));
    console.log(`HDR session accepted: ${source.title}`);
    let manifest;
    await expect
      .poll(
        async () => {
          const response = await fetch(session.media_url);
          if (response.status === 503) return false;
          assert.equal(response.status, 200, await response.clone().text());
          manifest = await response.text();
          return manifest.includes("segment_");
        },
        { timeout: 120000, intervals: [500, 1000, 2000] },
      )
      .toBe(true);
    const init = manifest.match(/URI="([^"]+)"/)[1];
    const segment = manifest.split("\n").find((line) => line && !line.startsWith("#"));
    const buffers = [];
    for (const name of [init, segment]) {
      const response = await fetch(new URL(name, session.media_url));
      assert.equal(response.status, 200);
      buffers.push(Buffer.from(await response.arrayBuffer()));
    }
    const sample = `${directory}/sdr-segment.mp4`;
    await writeFile(sample, Buffer.concat(buffers));
    const { stdout } = await execute(
      process.env.MEDIA_FFPROBE,
      ["-v", "error", "-show_streams", "-of", "json", sample],
      { windowsHide: true },
    );
    const video = JSON.parse(stdout).streams.find((stream) => stream.codec_type === "video");
    assert.equal(video.codec_name, "h264");
    assert.equal(video.color_transfer, "bt709");
    assert.equal(video.color_primaries, "bt709");
    assert.equal(video.color_space, "bt709");
    assert.equal(video.width, session.plan.output.width);
    assert.equal(video.height, session.plan.output.height);
    await execute(
      process.env.MEDIA_FFMPEG,
      ["-v", "error", "-i", sample, "-frames:v", "24", "-f", "null", "-"],
      { windowsHide: true },
    );
    const report = {
      title: source.title,
      mode: session.plan.mode,
      reasons: session.plan.reason_codes,
      width: video.width,
      height: video.height,
      transfer: video.color_transfer,
      decodedFrames: 24,
    };
    await writeFile(`${directory}/results.json`, JSON.stringify(report, null, 2));
    console.log(JSON.stringify(report));
  } finally {
    await api(`/api/v1/playback/sessions/${session.session_id}`, undefined, "DELETE");
    const after = await stat(source.path);
    assert.equal(before.size, after.size);
    assert.equal(before.mtimeMs, after.mtimeMs);
  }
});
