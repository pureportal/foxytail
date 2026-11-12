import { copyFile, writeFile } from "node:fs/promises";
import path from "node:path";

export async function createMediaFiles(data, ffmpeg, execute) {
  const subtitleFile = path.join(data, "fixture.srt");
  const chapterFile = path.join(data, "fixture.ffmetadata");
  await writeFile(
    chapterFile,
    ";FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=6000\ntitle=Opening\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=6000\nEND=12000\ntitle=Ending\n",
  );
  await writeFile(
    subtitleFile,
    "1\n00:00:00,000 --> 00:00:06,000\nFirst subtitle\n\n2\n00:00:06,000 --> 00:00:12,000\nSecond subtitle\n",
  );
  await execute(ffmpeg, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=320x180:rate=24:duration=12",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=12",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:duration=12",
    "-i",
    subtitleFile,
    "-f",
    "ffmetadata",
    "-i",
    chapterFile,
    "-map_chapters",
    "4",
    "-map",
    "0:v",
    "-map",
    "1:a",
    "-map",
    "2:a",
    "-map",
    "3:s",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    "-c:s",
    "mov_text",
    "-metadata:s:a:0",
    "language=eng",
    "-metadata:s:a:1",
    "language=spa",
    "-disposition:a:0",
    "default",
    "-disposition:a:1",
    "0",
    "-metadata:s:s:0",
    "language=eng",
    "-movflags",
    "+faststart",
    path.join(data, "movies", "Synthetic Movie.mp4"),
  ]);
  await copyFile(
    path.join(data, "movies", "Synthetic Movie.mp4"),
    path.join(data, "adult", "Private Fixture.mp4"),
  );
  await copyFile(subtitleFile, path.join(data, "movies", "Synthetic Movie.en.forced.srt"));
  await writeFile(
    path.join(data, "series", "tvshow.nfo"),
    "<tvshow><title>Synthetic Series</title><uniqueid type='tmdb'>900001</uniqueid></tvshow>",
  );
  for (const [name, numbering] of [
    [
      "Combined",
      "<season>1</season><episode>1</episode><episode>2</episode><absolute_episode>1</absolute_episode><absolute_episode>2</absolute_episode>",
    ],
    ["Third", "<season>1</season><episode>3</episode><absolute_episode>3</absolute_episode>"],
    ["Special", "<season>0</season><episode>1</episode><absolute_episode>4</absolute_episode>"],
    ["Unmatched", null],
  ]) {
    await copyFile(
      path.join(data, "movies", "Synthetic Movie.mp4"),
      path.join(data, "series", `${name}.mp4`),
    );
    if (numbering)
      await writeFile(
        path.join(data, "series", `${name}.nfo`),
        `<episodedetails><title>${name}</title>${numbering}</episodedetails>`,
      );
  }
  await copyFile(subtitleFile, path.join(data, "adult", "Private Fixture.en.forced.srt"));
  await writeFile(
    path.join(data, "movies", "Synthetic Movie.es.sdh.vtt"),
    "WEBVTT\n\npositioned\n00:00:00.000 --> 00:00:10.000 line:20% position:40%\nFirst <00:00:02.000><i>Second</i>\n\n",
  );
  await writeFile(
    path.join(data, "movies", "Synthetic Movie.ja.ass"),
    "[Script Info]\nScriptType: v4.00+\n",
  );
  await execute(ffmpeg, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=8",
    "-c:a",
    "flac",
    "-metadata",
    "title=Synthetic Track",
    "-metadata",
    "artist=Test Artist",
    "-metadata",
    "album=Test Album",
    "-metadata",
    "album_artist=Test Artist",
    "-metadata",
    "genre=Electronic",
    "-metadata",
    "date=2024",
    "-metadata",
    "track=1/2",
    "-metadata",
    "disc=1/1",
    path.join(data, "music", "track.flac"),
  ]);
  await execute(ffmpeg, [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=660:duration=8",
    "-c:a",
    "flac",
    "-metadata",
    "title=Second Track",
    "-metadata",
    "artist=Test Artist",
    "-metadata",
    "album=Test Album",
    "-metadata",
    "album_artist=Test Artist",
    "-metadata",
    "genre=Electronic",
    "-metadata",
    "date=2024",
    "-metadata",
    "track=2/2",
    "-metadata",
    "disc=1/1",
    path.join(data, "music", "second.flac"),
  ]);
  await writeFile(
    path.join(data, "music", "track.lrc"),
    "[00:00.00]Opening verse\n[00:02.00]Second verse\n[00:04.00]\n[00:06.00]Final verse\n",
  );
  await writeFile(
    path.join(data, "music", "second.txt"),
    "Plain verse\n\n<script>literal</script>\n星界",
  );
}
