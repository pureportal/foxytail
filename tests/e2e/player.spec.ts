import { mkdir, writeFile } from "node:fs/promises";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { promisify } from "node:util";
import { config } from "dotenv";
import {
  audioChoices,
  expect,
  openPlayerTracks,
  openScreen,
  openSettingsPage,
  playFromCard,
  recentlyAdded,
  subtitleChoices,
  test,
  type Page,
} from "./fixtures";
import { sectionFolder } from "../support/library-sections";

config({ quiet: true });
const run = promisify(execFile);
const ffmpeg = process.env.MEDIA_FFMPEG ?? "ffmpeg";
const schema = process.env.MEDIA_DB_SCHEMA!;

async function media(args: string[]) {
  await run(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args], { windowsHide: true });
}

function segment(type: number, pts: number, payload: number[]) {
  const header = Buffer.alloc(13);
  header.write("PG", 0, "latin1");
  header.writeUInt32BE(pts, 2);
  header.writeUInt32BE(0, 6);
  header[10] = type;
  header.writeUInt16BE(payload.length, 11);
  return Buffer.concat([header, Buffer.from(payload)]);
}

function word(value: number) {
  return [(value >> 8) & 255, value & 255];
}

function bitmapSubtitle(width: number, height: number) {
  const boxWidth = 200;
  const boxHeight = 60;
  const line = [0, 0x80 | 0x40 | (boxWidth >> 8), boxWidth & 255, 1, 0, 0];
  const rle = Array.from({ length: boxHeight }, () => line).flat();
  const x = (width - boxWidth) >> 1;
  const y = (height - boxHeight) >> 1;
  const objectLength = rle.length + 4;
  const show = 90 * 100;
  const hide = 90 * 11000;
  return Buffer.concat([
    segment(
      0x16,
      show,
      [
        word(width),
        word(height),
        [0x10],
        word(0),
        [0x80, 0, 0, 1],
        word(0),
        [0, 0],
        word(x),
        word(y),
      ].flat(),
    ),
    segment(0x17, show, [[1, 0], word(x), word(y), word(boxWidth), word(boxHeight)].flat()),
    segment(0x14, show, [0, 0, 1, 106, 202, 222, 255]),
    segment(
      0x15,
      show,
      [
        word(0),
        [0, 0xc0, (objectLength >> 16) & 255, (objectLength >> 8) & 255, objectLength & 255],
        word(boxWidth),
        word(boxHeight),
        rle,
      ].flat(),
    ),
    segment(0x80, show, []),
    segment(0x16, hide, [word(width), word(height), [0x10], word(1), [0, 0, 0, 0]].flat()),
    segment(0x17, hide, [[1, 0], word(x), word(y), word(boxWidth), word(boxHeight)].flat()),
    segment(0x80, hide, []),
  ]);
}

const styledSubtitle = `[Script Info]
ScriptType: v4.00+
PlayResX: 640
PlayResY: 360

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: Default,Arial,24,&H00FFFFFF,&H000000FF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,1,0,2,10,10,10,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
Dialogue: 0,0:00:00.00,0:00:40.00,Default,,0,0,0,,Styled {\\i1}caption{\\i0}
Dialogue: 0,0:00:40.00,0:01:20.00,Default,,0,0,0,,Later styled caption
`;

async function signIn(page: Page) {
  await page.goto("/");
  await page.getByLabel("Username", { exact: true }).fill("e2e-admin");
  await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
}

async function createLibrary(page: Page, name: string, root: string) {
  const identity = await (await page.request.get("/api/v1/auth/me")).json();
  const headers = { "X-CSRF-Token": identity.csrf };
  const created = await page.request.post("/api/v1/libraries", {
    headers,
    data: { name, roots: [{ folder: root }] },
  });
  expect(created.status()).toBe(200);
  const library = await created.json();
  await expect
    .poll(
      async () =>
        (await (await page.request.get(`/api/v1/items?library_id=${library.id}`)).json()).items
          .length,
      { timeout: 60000 },
    )
    .toBe(4);
  return library.id as string;
}

async function playTitle(page: Page, title: string) {
  await playFromCard(
    page,
    page
      .getByRole("region", { name: "Recently added movies", exact: true })
      .getByRole("listitem")
      .filter({ has: page.getByRole("button", { name: title, exact: true }) }),
  );
}

async function openTitle(page: Page, title: string) {
  await recentlyAdded(page, "movies", title);
  await playTitle(page, title);
  const player = page.getByRole("main", { name: "Video player" });
  await expect(player).toBeVisible();
  return player;
}

function nextSession(page: Page) {
  return page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/v1/playback/sessions") &&
      response.request().method() === "POST",
    { timeout: 65000 },
  );
}

async function centerPixel(page: Page) {
  return page.locator("video").evaluate((node: HTMLVideoElement) => {
    const canvas = document.createElement("canvas");
    canvas.width = node.videoWidth;
    canvas.height = node.videoHeight;
    const context = canvas.getContext("2d")!;
    context.drawImage(node, 0, 0);
    return Array.from(
      context.getImageData(node.videoWidth >> 1, node.videoHeight >> 1, 1, 1).data.slice(0, 3),
    );
  });
}

async function playbackPosition(page: Page) {
  return Number(await page.getByRole("slider", { name: "Playback position" }).inputValue());
}

test.describe("Player", () => {
  test.describe.configure({ mode: "serial" });
  test.setTimeout(300000);
  let libraryRoot: string;
  let root: string;
  let libraryCreated = false;

  test.beforeEach(async ({ page }) => {
    await signIn(page);
    if (!libraryCreated) await createLibrary(page, "Player lab", libraryRoot);
    libraryCreated = true;
  });

  test.beforeAll(async () => {
    test.setTimeout(420000);
    libraryRoot = path.resolve("data", schema, `player-${randomUUID()}`);
    root = sectionFolder(libraryRoot, "movie");
    await mkdir(root, { recursive: true });
    const subtitles = path.join(root, "styled.source");
    await writeFile(subtitles, styledSubtitle);
    await media([
      "-f",
      "lavfi",
      "-i",
      "color=c=red:size=320x180:rate=24:duration=80",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:size=320x180:rate=24:duration=80",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=80",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=880:duration=80",
      "-f",
      "ass",
      "-i",
      subtitles,
      "-map",
      "0:v",
      "-map",
      "1:v",
      "-map",
      "2:a",
      "-map",
      "3:a",
      "-map",
      "4:s",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-g",
      "48",
      "-c:a",
      "aac",
      "-c:s",
      "ass",
      "-metadata:s:a:0",
      "language=eng",
      "-metadata:s:a:1",
      "language=ger",
      "-metadata:s:s:0",
      "language=jpn",
      path.join(root, "Track Lab.mkv"),
    ]);
    const bitmap = path.join(root, "bitmap.source");
    await writeFile(bitmap, bitmapSubtitle(320, 180));
    await media([
      "-f",
      "lavfi",
      "-i",
      "color=c=black:size=320x180:rate=24:duration=20",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=20",
      "-f",
      "sup",
      "-i",
      bitmap,
      "-map",
      "0:v",
      "-map",
      "1:a",
      "-map",
      "2:s",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "aac",
      "-c:s",
      "copy",
      "-metadata:s:s:0",
      "language=eng",
      path.join(root, "Bitmap Lab.mkv"),
    ]);
    await media([
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=320x180:rate=24:duration=8",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=8",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p10le",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      path.join(root, "Tenbit Lab.mp4"),
    ]);
    await media([
      "-f",
      "lavfi",
      "-i",
      "testsrc2=size=854x480:rate=30:duration=300",
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=300",
      "-c:v",
      "libx264",
      "-preset",
      "ultrafast",
      "-pix_fmt",
      "yuv420p",
      "-g",
      "60",
      "-c:a",
      "aac",
      "-movflags",
      "+faststart",
      path.join(root, "Long Lab.mp4"),
    ]);
  });

  test.beforeAll(async () => {
    for (const title of ["Track Lab", "Bitmap Lab", "Tenbit Lab", "Long Lab"])
      await writeFile(path.join(root, `${title}.nfo`), `<movie><title>${title}</title></movie>`);
  });

  test("audio, video and styled subtitle tracks switch during playback from the current position", async ({
    page,
  }) => {
    const player = await openTitle(page, "Track Lab");
    await openPlayerTracks(player);
    const english = audioChoices(player).getByRole("radio", { name: /English/ });
    const german = audioChoices(player).getByRole("radio", { name: /German/ });
    const subtitlesOff = subtitleChoices(player).getByRole("radio", { name: "Off", exact: true });
    await expect(subtitlesOff).toBeEnabled({ timeout: 65000 });
    await expect(english).toBeChecked();
    await expect.poll(() => centerPixel(page).then(([red]) => red!)).toBeGreaterThan(180);
    await page.locator("video").evaluate((video: HTMLVideoElement) => video.pause());
    await player.getByRole("slider", { name: "Playback position" }).fill("50");
    await expect.poll(() => playbackPosition(page)).toBeGreaterThanOrEqual(49);

    let changed = nextSession(page);
    await german.click();
    const audio = await (await changed).json();
    expect(audio.plan.audio_track).toBe(3);
    expect(audio.plan.mode).toBe("remux");
    await expect(german).toBeChecked();
    await expect(subtitlesOff).toBeEnabled({ timeout: 65000 });
    await expect.poll(() => playbackPosition(page)).toBeGreaterThanOrEqual(49);
    await expect(
      page.locator("video").evaluate((video: HTMLVideoElement) => video.paused),
    ).resolves.toBe(true);

    changed = nextSession(page);
    await subtitleChoices(player)
      .getByRole("radio", { name: /Japanese.*ASS/ })
      .click();
    const captions = await (await changed).json();
    expect(captions.plan.subtitle_track).toBe(4);
    expect(captions.plan.subtitle_burn_in).toBe(false);
    await expect(subtitlesOff).toBeEnabled({ timeout: 65000 });
    await expect
      .poll(async () => (await page.request.get(captions.subtitle_url)).text(), { timeout: 60000 })
      .toContain("Styled <i>caption</i>");
    await expect(page.locator(".player-captions")).toContainText("Later styled caption", {
      timeout: 15000,
    });

    await player.getByRole("button", { name: "Settings", exact: true }).click();
    changed = nextSession(page);
    const videoTrack = player.getByRole("combobox", { name: "Video track", exact: true });
    await videoTrack.selectOption({ index: 1 });
    const blue = await (await changed).json();
    expect(blue.plan.video_track).toBe(1);
    expect(blue.plan.reason_codes).toContain("VIDEO_TRACK_SELECTION");
    await expect(videoTrack).toBeEnabled({ timeout: 65000 });
    await expect(videoTrack).toHaveValue("1");
    await expect
      .poll(() => centerPixel(page).then(([red, , blueChannel]) => blueChannel! - red!), {
        timeout: 20000,
      })
      .toBeGreaterThan(100);
    await expect.poll(() => playbackPosition(page)).toBeGreaterThanOrEqual(49);

    const movies = await (await page.request.get("/api/v1/movies?query=Track%20Lab")).json();
    const languages = `/api/v1/movies/${movies.items[0].id}/languages`;
    await expect
      .poll(async () => (await page.request.get(languages)).json())
      .toEqual({
        audio_language: "de",
        subtitle_mode: "always",
        subtitle_language: "ja",
      });
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    await page.evaluate(() => localStorage.removeItem("foxytail.player.preferences"));
    const reopened = nextSession(page);
    await playTitle(page, "Track Lab");
    const remembered = await (await reopened).json();
    expect(remembered.plan.audio_track).toBe(3);
    expect(remembered.plan.subtitle_track).toBe(4);
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    const { csrf } = await (await page.request.get("/api/v1/auth/me")).json();
    expect(
      (await page.request.delete(languages, { headers: { "X-CSRF-Token": csrf } })).status(),
    ).toBe(204);
    await page.evaluate(() => {
      localStorage.removeItem("foxytail.player.preferences");
      localStorage.removeItem("foxytail.player.title-tracks");
    });
  });

  test("a subtitle file from this device plays without changing the server track", async ({
    page,
  }) => {
    const player = await openTitle(page, "Long Lab");
    await expect(player.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
      timeout: 65000,
    });
    await openPlayerTracks(player);
    await player.getByLabel("Subtitle file", { exact: true }).setInputFiles({
      name: "wrong.txt",
      mimeType: "text/plain",
      buffer: Buffer.from("not supported"),
    });
    await expect(player.getByRole("alert")).toContainText("SRT, WebVTT, ASS or SSA");
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect(player.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
      timeout: 65000,
    });
    await player.getByLabel("Subtitle file", { exact: true }).setInputFiles({
      name: "Local captions.srt",
      mimeType: "text/plain",
      buffer: Buffer.from("1\r\n00:00:00,000 --> 00:05:00,000\r\nFrom this device\r\n"),
    });
    await expect(page.locator(".player-captions")).toContainText("From this device", {
      timeout: 15000,
    });
    await expect(
      subtitleChoices(player).getByRole("radio", { name: /Local captions/ }),
    ).toBeChecked();
    await subtitleChoices(player).getByRole("radio", { name: "Off", exact: true }).click();
    await expect(player.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
      timeout: 65000,
    });
    await expect(page.locator(".player-captions")).toBeEmpty();
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await page.evaluate(() => {
      localStorage.removeItem("foxytail.player.preferences");
      localStorage.removeItem("foxytail.player.title-tracks");
    });
  });

  test("subtitle lines, go to time and hold for speed stay in the current playback", async ({
    page,
  }, testInfo) => {
    const player = await openTitle(page, "Long Lab");
    const pause = player.getByRole("button", { name: "Pause", exact: true });
    await expect(pause).toBeEnabled({ timeout: 65000 });
    const video = page.locator("video");
    const button = player.getByRole("button", { name: "Go to time", exact: true });
    const field = player.getByRole("textbox", { name: "Go to time", exact: true });
    await button.click();
    await field.fill("soon");
    await field.press("Enter");
    await expect(field).toHaveAttribute("aria-invalid", "true");
    await field.fill("1:30");
    await field.press("Enter");
    await expect(field).toHaveCount(0);
    await expect.poll(() => playbackPosition(page)).toBeGreaterThanOrEqual(90);
    await page.keyboard.press("t");
    await expect(field).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(field).toHaveCount(0);
    await expect(player).toBeVisible();

    const viewport = player.locator(".player-viewport");
    const box = (await viewport.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.playbackRate)).toBe(2);
    await page.mouse.up();
    await expect.poll(() => video.evaluate((node: HTMLVideoElement) => node.playbackRate)).toBe(1);
    await page.waitForFunction(() => document.querySelector("video")?.paused === false);

    await openPlayerTracks(player);
    await player.getByLabel("Subtitle file", { exact: true }).setInputFiles({
      name: "Local lines.ass",
      mimeType: "text/plain",
      buffer: Buffer.from(
        [
          "[Script Info]",
          "ScriptType: v4.00+",
          "",
          "[Events]",
          "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
          "Dialogue: 0,0:02:30.00,0:02:40.00,Default,,0,0,0,,Gamma {\\i1}line{\\i0}, with comma",
          "Dialogue: 0,0:02:00.00,0:02:10.00,Default,,0,0,0,,Alpha line",
          "Dialogue: 0,0:03:00.00,0:03:10.00,Default,,0,0,0,,{\\p1}m 0 0 l 1 1{\\p0}",
        ].join("\r\n"),
      ),
    });
    await expect(subtitleChoices(player).getByRole("radio", { name: /Local lines/ })).toBeChecked();
    await player.getByRole("button", { name: "Subtitle lines", exact: true }).click();
    const lines = player.getByRole("region", { name: "Subtitle lines", exact: true });
    await expect(lines.getByRole("listitem")).toHaveCount(2);
    await expect(lines.getByRole("listitem").first()).toContainText("Alpha line");
    await page.screenshot({ path: testInfo.outputPath("player-subtitle-lines.png") });
    await lines.getByRole("searchbox", { name: "Search subtitles", exact: true }).fill("gamma");
    await expect(lines.getByRole("listitem")).toHaveCount(1);
    await lines.getByRole("button", { name: /Gamma line, with comma/ }).click();
    await expect.poll(() => playbackPosition(page)).toBeGreaterThanOrEqual(150);
    await expect(page.locator(".player-captions")).toContainText("Gamma line, with comma");
    await lines.getByRole("searchbox", { name: "Search subtitles", exact: true }).fill("");
    await lines.getByRole("button", { name: /Gamma line, with comma/ }).focus();
    await expect(lines.getByRole("button", { name: /Gamma line/ })).toHaveAttribute(
      "aria-current",
      "true",
    );
    await video.evaluate((node: HTMLVideoElement) => node.pause());
    await player.getByRole("searchbox", { name: "Search subtitles", exact: true }).blur();
    await page.keyboard.press("Escape");
    await expect(lines).toHaveCount(0);
    await page.locator("body").press("[");
    await expect.poll(() => playbackPosition(page)).toBeLessThan(125);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await page.evaluate(() => {
      localStorage.removeItem("foxytail.player.preferences");
      localStorage.removeItem("foxytail.player.title-tracks");
    });
  });

  test("the sleep timer pauses video", async ({ page }) => {
    await page.clock.install();
    await page.reload();
    const player = await openTitle(page, "Long Lab");
    await expect(player.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
      timeout: 65000,
    });
    await player.getByRole("button", { name: "Settings", exact: true }).click();
    await player.getByRole("combobox", { name: "Sleep timer", exact: true }).selectOption("1");
    await expect(player.getByLabel("Time until pause", { exact: true })).toBeVisible();
    await page.clock.fastForward(61000);
    await expect
      .poll(() => page.locator("video").evaluate((node: HTMLVideoElement) => node.paused))
      .toBe(true);
    await expect(player.getByRole("combobox", { name: "Sleep timer", exact: true })).toHaveValue(
      "0",
    );
    await player.getByRole("button", { name: "Close player", exact: true }).click();
  });

  test("device playback defaults choose tracks, quality and remembered subtitle timing", async ({
    page,
  }, testInfo) => {
    const defaults = await (await page.request.get("/api/v1/profile/playback-languages")).json();
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Playback");
    const settings = page.getByRole("tabpanel", { name: "Playback", exact: true });
    const movies = settings.getByRole("group", { name: "Movies", exact: true });
    await movies
      .getByRole("combobox", { name: "Add audio language", exact: true })
      .selectOption("de");
    await expect(movies.getByRole("button", { name: "Remove German", exact: true })).toBeVisible();
    await movies.getByRole("combobox", { name: "Subtitles", exact: true }).selectOption("always");
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/profile/playback-languages") &&
        response.request().method() === "PUT",
    );
    await movies
      .getByRole("combobox", { name: "Add subtitle language", exact: true })
      .selectOption("ja");
    expect((await saved).status()).toBe(204);
    await settings
      .getByRole("combobox", { name: "Maximum quality", exact: true })
      .selectOption("360");
    await settings.getByLabel("Color", { exact: true }).selectOption("yellow");
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(settings.locator(".subtitle-preview")).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath("playback-settings-phone.png"),
      fullPage: true,
    });
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.screenshot({ path: testInfo.outputPath("playback-settings-desktop.png") });

    await openScreen(page, "Home");
    const chosen = nextSession(page);
    const player = await openTitle(page, "Track Lab");
    const session = await (await chosen).json();
    expect(session.plan.audio_track).toBe(3);
    expect(session.plan.subtitle_track).toBe(4);
    await openPlayerTracks(player);
    const later = player.getByRole("button", { name: "Show subtitles later", exact: true });
    await expect(later).toBeEnabled({ timeout: 65000 });
    await later.click();
    await later.click();
    await expect(player.getByLabel("Subtitle delay value", { exact: true })).toHaveText("+0.2 s");
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
    await playTitle(page, "Track Lab");
    await openPlayerTracks(player);
    await expect(player.getByLabel("Subtitle delay value", { exact: true })).toHaveText("+0.2 s");
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);

    const capped = nextSession(page);
    await playTitle(page, "Long Lab");
    const limited = await (await capped).json();
    expect(limited.plan.mode).toBe("video-transcode");
    await player.getByRole("button", { name: "Settings", exact: true }).click();
    await expect(player.getByRole("combobox", { name: "Quality", exact: true })).toHaveValue("360");
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    const { csrf } = await (await page.request.get("/api/v1/auth/me")).json();
    expect(
      (
        await page.request.put("/api/v1/profile/playback-languages", {
          data: defaults,
          headers: { "X-CSRF-Token": csrf },
        })
      ).status(),
    ).toBe(204);
    await page.evaluate(() => {
      localStorage.removeItem("foxytail.player.preferences");
      localStorage.removeItem("foxytail.player.title-tracks");
    });
  });

  test("image subtitles are rendered into the picture", async ({ page }) => {
    const player = await openTitle(page, "Bitmap Lab");
    await openPlayerTracks(player);
    const off = subtitleChoices(player).getByRole("radio", { name: "Off", exact: true });
    await expect(off).toBeEnabled({ timeout: 65000 });
    await page.locator("video").evaluate((video: HTMLVideoElement) => {
      video.pause();
      video.currentTime = 0;
    });
    const changed = nextSession(page);
    await subtitleChoices(player)
      .getByRole("radio", { name: /English.*PGS/ })
      .click();
    const session = await (await changed).json();
    expect(session.plan.mode).toBe("video-transcode");
    expect(session.plan.subtitle_burn_in).toBe(true);
    expect(session.plan.reason_codes).toContain("SUBTITLE_BURN_IN");
    expect(session.subtitle_url).toBeNull();
    await expect(off).toBeEnabled({ timeout: 120000 });
    await expect(player.getByRole("button", { name: "Show subtitles later" })).toHaveCount(0);
    await page.locator("video").evaluate((video: HTMLVideoElement) => {
      video.currentTime = 2;
    });
    await expect
      .poll(() => centerPixel(page).then(([red]) => red!), { timeout: 30000 })
      .toBeGreaterThan(150);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
  });

  test("a source the browser cannot decode is converted automatically", async ({ page }) => {
    await page.addInitScript(() => {
      const original = HTMLMediaElement.prototype.canPlayType;
      HTMLMediaElement.prototype.canPlayType = function (type: string) {
        return type.includes("avc1.6E") ? "" : original.call(this, type);
      };
    });
    await page.reload();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const started = nextSession(page);
    const player = await openTitle(page, "Tenbit Lab");
    const session = await (await started).json();
    expect(session.plan.mode).toBe("video-transcode");
    expect(session.plan.video_codec).toBe("h264");
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime), {
        timeout: 120000,
      })
      .toBeGreaterThan(0.1);
    await expect(player.getByRole("alert")).toHaveCount(0);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
  });

  test("playback failures retry with audio and then video conversion", async ({ page }) => {
    const sessions: Array<{ id: string; mode: string }> = [];
    page.on("response", async (response) => {
      if (
        response.url().endsWith("/api/v1/playback/sessions") &&
        response.request().method() === "POST" &&
        response.ok()
      ) {
        const session = await response.json();
        sessions.push({ id: session.session_id, mode: session.plan.mode });
      }
    });
    await page.route(/\/playback\/sessions\/[^/]+\/original/, (route) =>
      route.fulfill({ status: 200, contentType: "video/mp4", body: "not a video" }),
    );
    await page.route(/\/playback\/sessions\/[^/]+\/hls\/(init\.mp4|segment_)/, (route) => {
      const session = sessions.find((entry) => route.request().url().includes(entry.id));
      return session?.mode === "audio-transcode"
        ? route.fulfill({ status: 200, contentType: "video/mp4", body: "not a video" })
        : route.continue();
    });
    const player = await openTitle(page, "Tenbit Lab");
    await expect.poll(() => sessions.at(-1)?.mode, { timeout: 120000 }).toBe("video-transcode");
    expect(sessions.map((session) => session.mode)).toEqual([
      "direct",
      "audio-transcode",
      "video-transcode",
    ]);
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime), {
        timeout: 120000,
      })
      .toBeGreaterThan(0.1);
    await expect(player.getByRole("alert")).toHaveCount(0);
    await player.getByRole("button", { name: "Close player", exact: true }).click();
  });

  test("seeking past converted video restarts conversion at that position", async ({ page }) => {
    const player = await openTitle(page, "Long Lab");
    await expect(player.getByRole("button", { name: "Pause", exact: true })).toBeEnabled({
      timeout: 65000,
    });
    await player.getByRole("button", { name: "Settings", exact: true }).click();
    let changed = nextSession(page);
    await player.getByRole("combobox", { name: "Quality", exact: true }).selectOption("360");
    const converted = await (await changed).json();
    expect(converted.plan.mode).toBe("video-transcode");
    expect(converted.plan.output.height).toBeLessThanOrEqual(360);
    const quality = player.getByRole("combobox", { name: "Quality", exact: true });
    await expect(quality).toBeEnabled({ timeout: 65000 });
    await expect(quality).toHaveValue("360");
    changed = nextSession(page);
    await player.getByRole("slider", { name: "Playback position" }).fill("280");
    const restarted = await (await changed).json();
    expect(restarted.plan.start_position).toBeGreaterThanOrEqual(279);
    await expect(quality).toBeEnabled({ timeout: 65000 });
    await expect.poll(() => playbackPosition(page), { timeout: 30000 }).toBeGreaterThanOrEqual(279);
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime))
      .toBeLessThan(21);
    const progress = page.waitForRequest(
      (request) => request.url().endsWith("/progress") && request.method() === "POST",
    );
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    expect((await progress).postDataJSON().position).toBeGreaterThanOrEqual(279);
    await expect(player).toHaveCount(0);
  });

  test("overlay controls hide during playback and stay usable on phones and desktop", async ({
    page,
  }) => {
    const started = nextSession(page);
    const player = await openTitle(page, "Long Lab");
    const { preview_url: previewUrl } = await (await started).json();
    const frame = await page.request.get(`${previewUrl}&at=120`);
    expect(frame.status()).toBe(200);
    expect(frame.headers()["content-type"]).toBe("image/jpeg");
    expect((await frame.body()).subarray(0, 2).toString("hex")).toBe("ffd8");
    expect((await page.request.get(`${previewUrl}&at=-1`)).status()).toBe(400);
    expect(
      (
        await page.request.get(previewUrl.replace(/ticket=[^&]+/, "ticket=wrong") + "&at=1")
      ).status(),
    ).toBe(404);
    const pause = player.getByRole("button", { name: "Pause", exact: true });
    await expect(pause).toBeEnabled({ timeout: 65000 });
    const box = await player.boundingBox();
    await page.mouse.move(box!.width / 2, box!.height / 2);
    await expect(player).not.toHaveClass(/player-chrome-hidden/);
    await page.mouse.move(box!.width / 2 + 2, box!.height / 2 + 2);
    await expect(player).toHaveClass(/player-chrome-hidden/, { timeout: 8000 });
    await page.mouse.move(box!.width / 2 + 10, box!.height / 2 + 10);
    await expect(player).not.toHaveClass(/player-chrome-hidden/);
    await page.keyboard.press("k");
    await expect(player.getByRole("button", { name: "Play", exact: true })).toBeVisible();
    await page.waitForTimeout(3500);
    await expect(player).not.toHaveClass(/player-chrome-hidden/);
    await page.keyboard.press("?");
    await expect(player.getByRole("region", { name: "Keyboard shortcuts" })).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(player.getByRole("region", { name: "Keyboard shortcuts" })).toHaveCount(0);
    await expect(player).toBeVisible();
    await page.keyboard.press("i");
    await expect(player.getByRole("region", { name: "Stream info" })).toContainText("Direct");
    await page.keyboard.press("ArrowUp");
    await page.keyboard.press("m");
    await expect(player.getByRole("button", { name: "Unmute", exact: true })).toBeVisible();
    await page.keyboard.press("z");
    await expect(page.locator(".player-viewport")).toHaveClass(/player-fit-cover/);
    await page.keyboard.press("z");
    await page.keyboard.press("z");
    await page.keyboard.press("5");
    await expect.poll(() => playbackPosition(page)).toBeGreaterThanOrEqual(149);
    await player.locator(".player-scrubber").hover();
    await expect(player.locator(".player-preview img")).toBeVisible({ timeout: 15000 });
    await page.screenshot({ path: "test-results/player-desktop-preview.png" });
    const settings = player.getByRole("button", { name: "Settings", exact: true });
    await settings.click();
    const settingsPanel = player.getByRole("region", { name: "Settings" });
    await expect(settingsPanel.locator(":focus")).toHaveCount(1);
    await page.keyboard.press("Escape");
    await expect(settingsPanel).toHaveCount(0);
    await expect(settings).toBeFocused();
    await settings.click();
    await player.getByRole("button", { name: "Adjust picture", exact: true }).click();
    await player.getByRole("slider", { name: "Brightness" }).fill("120");
    await expect(page.locator("video")).toHaveCSS("filter", /brightness\(1\.2\)/);
    await page.screenshot({ path: "test-results/player-desktop-settings.png" });
    await player.getByRole("button", { name: "Reset picture", exact: true }).click();
    await expect(page.locator("video")).toHaveCSS("filter", "none");
    await player.getByRole("combobox", { name: "Volume boost" }).selectOption("150");
    await expect(player.getByRole("alert")).toHaveCount(0);
    await page.locator("video").evaluate((video: HTMLVideoElement) => video.play());
    await expect
      .poll(() => page.locator("video").evaluate((video: HTMLVideoElement) => video.currentTime))
      .toBeGreaterThan(150);
    await player.getByRole("combobox", { name: "Volume boost" }).selectOption("100");
    await player.focus();
    await page.keyboard.press("b");
    await expect(player.locator(".player-flash")).toContainText("Loop from");
    const loopStart = await playbackPosition(page);
    await page.locator("video").evaluate((video: HTMLVideoElement) => {
      video.currentTime += 8;
    });
    await expect.poll(() => playbackPosition(page)).toBeGreaterThan(loopStart + 6);
    await page.keyboard.press("b");
    await expect(player.locator(".player-flash")).toContainText("Loop to");
    await expect.poll(() => playbackPosition(page), { timeout: 20000 }).toBeLessThan(loopStart + 3);
    await page.keyboard.press("b");
    await expect(player.locator(".player-flash")).toContainText("Loop off");
    await page.locator("video").evaluate((video: HTMLVideoElement) => video.pause());
    await player.getByRole("combobox", { name: "Speed" }).selectOption("1.5");
    expect(await page.evaluate(() => sessionStorage.getItem("foxytail.player.rate"))).toBe("1.5");
    await player.getByRole("combobox", { name: "Speed" }).selectOption("1");
    await player.getByRole("checkbox", { name: "Night mode" }).check();
    await expect(player.getByRole("alert")).toHaveCount(0);
    await player.getByRole("checkbox", { name: "Night mode" }).uncheck();
    await player.getByRole("button", { name: "Close settings", exact: true }).click();
    await openPlayerTracks(player);
    await page.screenshot({ path: "test-results/player-desktop-tracks.png" });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: "test-results/player-phone-tracks.png" });
    await player.getByRole("button", { name: "Close audio and subtitles", exact: true }).click();
    await page.screenshot({ path: "test-results/player-phone-controls.png" });
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
    for (const name of ["Play", "Back 10 seconds", "Forward 10 seconds", "Settings"]) {
      const control = await player.getByRole("button", { name, exact: true }).boundingBox();
      expect(control!.x).toBeGreaterThanOrEqual(0);
      expect(control!.x + control!.width).toBeLessThanOrEqual(390);
      expect(control!.width).toBeGreaterThanOrEqual(44);
    }
    await page.setViewportSize({ width: 844, height: 390 });
    await page.screenshot({ path: "test-results/player-phone-landscape.png" });
    await player.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(player).toHaveCount(0);
  });
});
