import { execFile } from "node:child_process";
import { promisify } from "node:util";

export async function poster(file: string, color: string) {
  await promisify(execFile)(
    process.env.MEDIA_FFMPEG ?? "ffmpeg",
    [
      "-hide_banner",
      "-loglevel",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      `color=c=${color}:s=768x1152`,
      "-frames:v",
      "1",
      "-threads",
      "2",
      file,
    ],
    { windowsHide: true },
  );
}
