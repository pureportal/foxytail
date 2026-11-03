import { config } from "dotenv";
import { spawnSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";

config({ quiet: true });
const directory = path.resolve(
  process.argv[2] ?? `test-results/container-subtitles-${randomUUID()}`,
);
await mkdir(path.dirname(directory), { recursive: true });
await mkdir(directory);
const result = spawnSync(
  process.env.MEDIA_FFMPEG ?? "ffmpeg",
  [
    "-hide_banner",
    "-loglevel",
    "error",
    "-nostdin",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=128x128:rate=24:duration=4",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    path.join(directory, "Film.mp4"),
  ],
  { stdio: "inherit", windowsHide: true, timeout: 60000 },
);
if (result.error) throw result.error;
if (result.status !== 0) throw new Error("Subtitle video fixture could not be generated");
await writeFile(
  path.join(directory, "Film.en.srt"),
  "1\n00:00:00,000 --> 00:00:04,000\nContainer SRT\n",
);
await writeFile(
  path.join(directory, "Film.es.vtt"),
  "WEBVTT\n\npositioned\n00:00:00.000 --> 00:00:04.000 line:20% position:40%\n<i>Container VTT</i>\n\n",
);
process.stdout.write(`${directory}\n`);
