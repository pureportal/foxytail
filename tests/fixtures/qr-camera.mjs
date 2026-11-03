import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { config } from "dotenv";
import { serverConnectionFromQr } from "../../packages/sdk/src/index.ts";

config({ quiet: true });
const require = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const QRCode = require("qrcode");
const origin = serverConnectionFromQr(
  process.env.NATIVE_TEST_ORIGIN ?? "https://10.0.2.2:18496",
).origin;
const destination = path.resolve(process.argv[2] ?? "test-results/native-qr-camera.png");
assert(destination.endsWith(".png"), "The camera frame output must be a PNG file");
await mkdir(path.dirname(destination), { recursive: true });
const code = await QRCode.toBuffer(origin, { width: 240, margin: 4, errorCorrectionLevel: "M" });
await new Promise((resolve, reject) => {
  const child = spawn(
    process.env.MEDIA_FFMPEG ?? "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "image2pipe",
      "-c:v",
      "png",
      "-i",
      "pipe:0",
      "-vf",
      "pad=640:480:32:32:white",
      "-frames:v",
      "1",
      "-update",
      "1",
      destination,
    ],
    { windowsHide: true, stdio: ["pipe", "ignore", "pipe"] },
  );
  let error = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    error = (error + chunk).slice(-16384);
  });
  child.on("error", reject);
  child.stdin.on("error", reject);
  child.on("exit", (status) =>
    status === 0
      ? resolve()
      : reject(new Error(`Camera frame generation failed (${status}): ${error}`)),
  );
  child.stdin.end(code);
});
const image = await readFile(destination);
assert.equal(image.readUInt32BE(16), 640);
assert.equal(image.readUInt32BE(20), 480);
await writeFile(
  destination.replace(/\.png$/, ".json"),
  JSON.stringify(
    {
      origin,
      width: 640,
      height: 480,
      qrWidth: 240,
      offset: { x: 32, y: 32 },
      sha256: createHash("sha256").update(image).digest("hex"),
    },
    null,
    2,
  ) + "\n",
);
console.log(`Prepared synthetic camera frame: ${destination}`);
