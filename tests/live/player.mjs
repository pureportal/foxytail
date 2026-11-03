import assert from "node:assert/strict";
import { mkdir, stat, writeFile } from "node:fs/promises";
import { chromium, expect } from "@playwright/test";
import { withLiveSession } from "./session.mjs";

const output = process.env.LIVE_PLAYBACK_OUTPUT ?? "test-results/real-playback";
await mkdir(output, { recursive: true });
const results = [];
let passed = false;
await withLiveSession(async ({ db, token }) => {
  const files = (
    await db.query(
      "SELECT i.id,i.title,i.kind,i.metadata,f.id file_id,f.path,f.size,f.probe FROM items i JOIN media_files f ON f.item_id=i.id WHERE f.available ORDER BY f.size",
    )
  ).rows;
  const selected = [
    files.find(
      (file) =>
        file.kind === "movie" &&
        file.probe.streams.some((stream) => stream.codec_name === "h264") &&
        file.probe.streams.some((stream) => stream.codec_name === "subrip"),
    ),
    files.find((file) => file.kind === "anime" && file.probe.format.format_name.includes("mp4")),
    files.find(
      (file) =>
        file.kind === "series" &&
        file.probe.streams.filter((stream) => stream.codec_type === "audio").length > 1,
    ),
  ].filter(
    (file) => !process.env.LIVE_PLAYBACK_KIND || file?.kind === process.env.LIVE_PLAYBACK_KIND,
  );
  assert(
    selected.length > 0 && selected.every(Boolean),
    "Real movie, anime and multilingual series are required",
  );
  const preserved = await Promise.all(selected.map((file) => stat(file.path)));
  const browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL ?? "msedge",
    headless: true,
  });
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await context.addCookies([
    {
      name: "media_session",
      value: token,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Strict",
    },
  ]);
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("requestfailed", (request) => {
    if (request.url().includes("/playback/"))
      console.log(
        "Media request failed",
        new URL(request.url()).pathname,
        request.failure()?.errorText,
      );
  });
  const currentSession = () =>
    page
      .waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/playback/sessions") &&
          response.request().method() === "POST",
      )
      .then(async (response) => {
        assert.equal(response.status(), 200, await response.text());
        return response.json();
      });
  try {
    for (const file of selected) {
      console.log(`Testing ${file.kind}: ${file.title}`);
      await page.goto(process.env.LIVE_WEB_ORIGIN ?? "http://127.0.0.1:43991/");
      await page.getByRole("heading", { name: "Library", exact: true }).waitFor();
      const title = file.metadata.series_title ?? file.title;
      await page.getByLabel("Search", { exact: true }).fill(title);
      let target = page
        .locator("article")
        .filter({ has: page.getByRole("heading", { name: title, exact: true }) })
        .first();
      await expect(target).toBeVisible();
      if (file.kind === "series" || file.kind === "anime") {
        await target.getByRole("button", { name: "Episodes", exact: true }).click();
        await page
          .getByRole("group", { name: "Season", exact: true })
          .getByRole("button", { name: `Season ${file.metadata.season}`, exact: true })
          .click();
        target = page.locator(".episode-row").filter({
          has: page.getByRole("button", {
            name: new RegExp(
              `^Play Season ${file.metadata.season}, episode ${file.metadata.episode_numbers[0]}(?:,|$)`,
            ),
          }),
        });
        await expect(target).toBeVisible();
      }
      let [session] = await Promise.all([
        currentSession(),
        target.getByRole("button", { name: /^Play/ }).click(),
      ]);
      const player = page.getByRole("main", { name: "Video player" });
      await expect(page.getByRole("dialog")).toHaveCount(0);
      assert.deepEqual(await player.boundingBox(), { x: 0, y: 0, ...page.viewportSize() });
      const video = player.locator("video");
      await expect
        .poll(
          () =>
            video.evaluate(
              (video) => video.readyState >= 3 && video.currentTime > 0 && !video.paused,
            ),
          { timeout: 65000 },
        )
        .toBe(true);
      console.log(`Decoded ${file.kind} stream in full-window player`);
      await player.focus();
      await page.keyboard.press("k");
      await expect.poll(() => video.evaluate((video) => video.paused)).toBe(true);
      await page.keyboard.press("Space");
      await expect.poll(() => video.evaluate((video) => video.paused)).toBe(false);
      await player.getByRole("button", { name: "Pause", exact: true }).click();
      await expect.poll(() => video.evaluate((video) => video.paused)).toBe(true);
      await player.getByLabel("Speed", { exact: true }).selectOption("1.5");
      await player.getByRole("button", { name: "Mute", exact: true }).click();
      assert.equal(await video.evaluate((video) => video.muted), true);
      await player.getByRole("button", { name: "Unmute", exact: true }).click();
      const fullscreen = player.getByRole("button", { name: "Fullscreen", exact: true });
      if (await fullscreen.count()) {
        await fullscreen.click();
        await expect
          .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
          .toBe(true);
        await player.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
        await expect
          .poll(() => page.evaluate(() => Boolean(document.fullscreenElement)))
          .toBe(false);
      }
      const position = await video.evaluate((video) => video.currentTime);
      await player.getByRole("button", { name: "Forward 10 seconds" }).click();
      await expect
        .poll(() => video.evaluate((video) => video.currentTime), { timeout: 20000 })
        .toBeGreaterThan(position + 8);
      await player.getByRole("button", { name: "Back 10 seconds" }).click();
      await expect
        .poll(() => video.evaluate((video) => video.currentTime))
        .toBeLessThan(position + 2);
      await player.getByText("Audio and subtitles", { exact: true }).click();
      const audio = player.getByRole("combobox", { name: "Audio", exact: true });
      if (await audio.count()) {
        const value = await audio.inputValue();
        const next = await audio
          .locator("option")
          .evaluateAll(
            (options, value) => options.find((option) => option.value !== value).value,
            value,
          );
        [session] = await Promise.all([currentSession(), audio.selectOption(next)]);
        await expect(audio).toBeEnabled({ timeout: 65000 });
        assert.equal(session.plan.audio_track, Number(next));
        assert.equal(await video.evaluate((video) => video.paused), true);
        assert.equal(await video.evaluate((video) => video.playbackRate), 1.5);
        console.log("Audio track changed; pause and speed preserved");
        results.push({
          title: file.title,
          audioTrack: session.plan.audio_track,
          pausedAndSpeedPreserved: true,
        });
      }
      if (file.kind === "movie") {
        [session] = await Promise.all([
          currentSession(),
          player.getByLabel("Subtitles", { exact: true }).selectOption("2"),
        ]);
        await expect(player.getByLabel("Subtitles", { exact: true })).toBeEnabled({
          timeout: 65000,
        });
        await expect
          .poll(() =>
            video.evaluate((video) =>
              Array.from(video.textTracks).some(
                (track) => track.mode === "hidden" && track.cues?.length > 0,
              ),
            ),
          )
          .toBe(true);
        console.log("Selected subtitles loaded");
        await player.getByText("Subtitle appearance", { exact: true }).click();
        await player.getByLabel("Size", { exact: true }).selectOption("150");
        await player.getByLabel("Position", { exact: true }).selectOption("top");
        await player.getByLabel("Style", { exact: true }).selectOption("box");
        await player.getByLabel("Color", { exact: true }).selectOption("yellow");
        await player.getByLabel("Font", { exact: true }).selectOption("monospace");
        const caption = await video.evaluate((video) => {
          const cue = Array.from(video.textTracks).find(
            (track) => track.mode === "hidden" && track.cues?.length,
          ).cues[0];
          video.currentTime = cue.startTime + 0.1;
          return cue.text;
        });
        await expect
          .poll(
            () =>
              video.evaluate(
                (video) =>
                  !video.seeking &&
                  Array.from(video.textTracks).some(
                    (track) => track.mode === "hidden" && track.activeCues?.length > 0,
                  ),
              ),
            { timeout: 20000 },
          )
          .toBe(true);
        const captions = player.locator(".player-captions");
        await expect(captions).toHaveText(caption);
        await expect(captions).toHaveCSS("color", "rgb(255, 235, 59)");
        await expect(captions).toHaveCSS("font-family", "monospace");
        await expect(captions).toHaveAttribute("data-position", "top");
        await expect(captions.locator("span")).toHaveCSS("background-color", "rgba(0, 0, 0, 0.8)");
        await player.getByText("Buffer settings", { exact: true }).click();
        await player.getByLabel("Buffer ahead", { exact: true }).selectOption("60");
        await player.getByLabel("Keep behind", { exact: true }).selectOption("0");
        await player.getByText("Stream info", { exact: true }).click();
        await expect(player.getByText("Dropped frames", { exact: true })).toBeVisible();
        await player.evaluate((player) => (player.scrollTop = 0));
        await page.screenshot({ path: `${output}/desktop.png`, fullPage: true });
        await page.setViewportSize({ width: 390, height: 844 });
        await player.evaluate((player) => (player.scrollTop = 0));
        assert(await player.evaluate((player) => player.scrollWidth <= player.clientWidth + 1));
        assert(
          await captions.evaluate(
            (element) => parseFloat(getComputedStyle(element).fontSize) >= 21,
          ),
        );
        await page.screenshot({ path: `${output}/mobile.png`, fullPage: true });
        await page.setViewportSize({ width: 1440, height: 1000 });
        if (process.env.LIVE_PLAYBACK_CHECK === "appearance") {
          results.push({
            title: file.title,
            check: "subtitle appearance",
            responsive: "1440 and 390px",
            activeCues: true,
          });
          await player.getByRole("button", { name: "Close player", exact: true }).click();
          await expect(player).toHaveCount(0, { timeout: 20000 });
          continue;
        }
        await player.getByText("Stream info", { exact: true }).click();
        await player.getByText("Buffer settings", { exact: true }).click();
        const cached = (
          await db.query("SELECT artifact_id FROM playback_sessions WHERE id=$1", [
            session.session_id,
          ])
        ).rows[0].artifact_id;
        await expect
          .poll(
            async () =>
              (await db.query("SELECT state FROM playback_artifacts WHERE id=$1", [cached])).rows[0]
                ?.state,
            { timeout: 65000 },
          )
          .toBe("ready");
        await Promise.all([
          currentSession(),
          player.getByLabel("Subtitles", { exact: true }).selectOption(""),
        ]);
        await expect(player.getByLabel("Subtitles", { exact: true })).toBeEnabled({
          timeout: 65000,
        });
        await expect(captions).toBeEmpty();
        [session] = await Promise.all([
          currentSession(),
          player.getByLabel("Subtitles", { exact: true }).selectOption("2"),
        ]);
        await expect(player.getByLabel("Subtitles", { exact: true })).toBeEnabled({
          timeout: 65000,
        });
        assert.equal(
          (
            await db.query("SELECT artifact_id FROM playback_sessions WHERE id=$1", [
              session.session_id,
            ])
          ).rows[0].artifact_id,
          cached,
        );
        assert.equal(
          (
            await db.query(
              "SELECT count(*)::integer total FROM jobs WHERE kind='transcode' AND payload->>'artifact_id'=$1",
              [cached],
            )
          ).rows[0].total,
          1,
        );
        results.push({
          title: file.title,
          subtitles: "visible; position, size, font, color, style; off/on",
          cache: "same artifact and one generation job reused",
          responsive: "1440 and 390px",
        });
      }
      await player.getByRole("button", { name: "Play", exact: true }).click();
      const before = await video.evaluate((video) => video.currentTime);
      await expect
        .poll(() => video.evaluate((video) => video.currentTime))
        .toBeGreaterThan(before + 0.5);
      const metrics = await video.evaluate((video) => ({
        width: video.videoWidth,
        height: video.videoHeight,
        rate: video.playbackRate,
        frames: video.getVideoPlaybackQuality().totalVideoFrames,
        audioBytes: video.webkitAudioDecodedByteCount,
      }));
      assert(metrics.audioBytes > 0, "The selected audio stream must decode");
      results.push({
        title: file.title,
        kind: file.kind,
        mode: session.plan.mode,
        controls: "play, pause, seek forward/back, speed",
        ...metrics,
      });
      await player.getByRole("button", { name: "Close player", exact: true }).click();
      await expect(player).toHaveCount(0, { timeout: 20000 });
    }
    assert.deepEqual(errors, []);
    passed = true;
  } catch (error) {
    console.log(
      "Media state",
      await page.locator("video").evaluateAll((videos) =>
        videos.map((video) => ({
          ready: video.readyState,
          network: video.networkState,
          paused: video.paused,
          position: video.currentTime,
          error: video.error?.code,
          width: video.videoWidth,
          frames: video.getVideoPlaybackQuality().totalVideoFrames,
        })),
      ),
    );
    await page.screenshot({ path: `${output}/failure.png`, fullPage: true });
    await writeFile(
      `${output}/failure.txt`,
      `${error.stack}\n${await page.locator("body").innerText()}\n${JSON.stringify(errors)}`,
    );
    throw error;
  } finally {
    await browser.close();
    for (let index = 0; index < selected.length; index++) {
      const current = await stat(selected[index].path);
      assert.equal(current.size, preserved[index].size);
      assert.equal(current.mtimeMs, preserved[index].mtimeMs);
    }
    await writeFile(
      `${output}/results.json`,
      JSON.stringify({ passed, results, sourceFilesUnchanged: selected.length }, null, 2),
    );
  }
});
console.log(JSON.stringify(results, null, 2));
