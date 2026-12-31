import {
  cardAction,
  openDockExtras,
  changeServer,
  respondToConfirmation,
  openScreen,
  openSettingsPage,
  signOut,
  openRequestForm,
  nowPlaying,
  audioChoices,
  openPlayerTracks,
  subtitleChoices,
  createAccount,
  playFromCard,
  switchAccount,
  enterCredentials,
  adminEmail,
  recoveryLink,
} from "./fixtures";
import { test, expect, type Page, type BrowserContext } from "./fixtures";
import { cp } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import { randomUUID } from "node:crypto";
import { providerMetadataWorkflow } from "../fixtures/provider-metadata";
import { withMusicLibrary } from "./music-fixture";
import { sectionFolder } from "../support/library-sections";
const data = path.resolve("data", process.env.MEDIA_DB_SCHEMA!);
let adminCookies: Awaited<ReturnType<BrowserContext["cookies"]>> = [];
let ownMovie = "";
async function signIn(page: Page) {
  if (adminCookies.length) {
    await page.context().addCookies(adminCookies);
    if ((await page.request.get("/api/v1/me")).ok()) {
      await page.goto("/");
      await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
      return;
    }
    await page.context().clearCookies();
  }
  await page.goto("/");
  await enterCredentials(page);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
  adminCookies = await page.context().cookies();
}
function shelfCard(page: Page, shelf: "movies" | "music", title: string) {
  return page
    .getByRole("region", { name: `Recently added ${shelf}`, exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: title, exact: true }) });
}
function ownMovieCard(page: Page) {
  return page
    .getByRole("region", { name: "Recently added movies", exact: true })
    .locator(`[data-media-id="${ownMovie}"]`);
}
function moviePoster(page: Page, title: string) {
  return page
    .getByRole("list", { name: "Movies", exact: true })
    .getByRole("listitem")
    .filter({ has: page.getByRole("button", { name: title, exact: true }) });
}
function videoPlayer(page: Page) {
  return page.getByRole("main", { name: "Video player" });
}
test.describe.serial("Real server workflows", () => {
  test("sign-in failures and library scanning", async ({ page }) => {
    await page.goto("/");
    await enterCredentials(page, adminEmail, "wrong-password");
    const rejected = page.waitForResponse(
      (response) =>
        response.url().endsWith("/auth/password/sign-in") && response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    expect((await rejected).status()).toBe(401);
    await expect(page.getByRole("alert")).toContainText(
      "Sign-in failed. Check your email address or username and your password.",
    );
    await page.getByLabel("Password", { exact: true }).fill(process.env.E2E_ADMIN_PASSWORD!);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const { csrf } = await (await page.request.get("/api/v1/me")).json();
    const libraryIds = new Map<string, string>();
    for (const [name, kind, folder] of [
      ["Movies", "movie", "movies"],
      ["Music", "music", "music"],
      ["Private", "adult", "adult"],
    ] as const) {
      const root = path.join(data, `workflows-${folder}-${randomUUID()}`);
      await cp(path.join(data, folder), sectionFolder(root, kind), { recursive: true });
      const created = await page.request.post("/api/v1/libraries", {
        headers: { "X-CSRF-Token": csrf },
        data: { name, roots: [{ folder: root }] },
      });
      expect(created.status()).toBe(201);
      libraryIds.set(name, (await created.json()).id);
    }
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Libraries");
    for (const name of ["Movies", "Music"])
      await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await expect(async () => {
      const jobsResponse = await page.request.get("/api/v1/worker-jobs?limit=100");
      expect(jobsResponse.status()).toBe(200);
      const jobs = (await jobsResponse.json()).items;
      expect(
        jobs.filter(
          (job: { state: string; errorCode: string | null }) =>
            job.state === "failed" || job.errorCode,
        ),
      ).toEqual([]);
      const recent = (
        await (
          await page.request.get(
            "/api/v1/items?section=movies&sort=added&groupTitles=true&limit=20",
          )
        ).json()
      ).items;
      const scanned = recent.find(
        (item: { libraryId: string; title: string }) =>
          item.libraryId === libraryIds.get("Movies") && item.title === "Synthetic Movie",
      );
      expect(scanned).toBeDefined();
      ownMovie = scanned.id;
      await page.reload();
      await expect(
        ownMovieCard(page).getByRole("button", { name: "Synthetic Movie", exact: true }),
      ).toBeVisible({ timeout: 2000 });
    }).toPass({ timeout: 30000 });
    await expect(page.getByText("Private Fixture", { exact: true })).toHaveCount(0);
  });
  test("home cards open the title details instead of playing", async ({ page }) => {
    await signIn(page);
    const homeMovie = ownMovieCard(page);
    const toggleWatchlist = async (label: string) => {
      await homeMovie
        .getByRole("button", { name: "More for Synthetic Movie", exact: true })
        .click();
      await page.getByRole("menuitem", { name: label, exact: true }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
    };
    await toggleWatchlist("Add to watchlist");
    await toggleWatchlist("Remove from watchlist");
    await homeMovie.getByRole("button", { name: "More for Synthetic Movie", exact: true }).click();
    await expect(
      page.getByRole("menuitem", { name: "Add to watchlist", exact: true }),
    ).toBeVisible();
    await page.keyboard.press("Escape");
    await ownMovieCard(page).getByRole("button", { name: "Synthetic Movie", exact: true }).click();
    await expect(page).toHaveURL(/\/movies\/[0-9a-f-]{36}$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "Synthetic Movie", exact: true }),
    ).toBeVisible();
    await expect(videoPlayer(page)).toHaveCount(0);
    await page.goBack();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    await shelfCard(page, "music", "Test Album")
      .getByRole("button", { name: "Test Album", exact: true })
      .click();
    await expect(
      page
        .getByRole("region", { name: "Music library", exact: true })
        .getByRole("heading", { name: "Test Album", exact: true }),
    ).toBeVisible();
    await expect(page.locator("audio")).toHaveCount(0);
  });
  test("favorites, watched state and actual playback", async ({ page }) => {
    await signIn(page);
    const movie = ownMovieCard(page);
    await cardAction(page, movie, "Add to favorites");
    await cardAction(page, movie, "Mark as watched");
    await expect(movie.locator(".media-poster-watched")).toBeVisible();
    await cardAction(page, movie, "Reset watch state");
    await expect(movie.locator(".media-poster-watched")).toHaveCount(0);
    await movie.getByRole("button", { name: "More for Synthetic Movie" }).click();
    await expect(page.getByRole("menuitem", { name: "Remove from favorites" })).toBeVisible();
    await page.keyboard.press("Escape");
    await playFromCard(page, movie);
    await expect(videoPlayer(page)).toBeVisible();
    await expect(async () => {
      expect(
        await page.locator("video").evaluate((video) => (video as HTMLVideoElement).currentTime),
      ).toBeGreaterThan(0.1);
    }).toPass({ timeout: 65000 });
    await page.locator("video").evaluate((video) => {
      (video as HTMLVideoElement).currentTime = 5;
    });
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(videoPlayer(page)).toHaveCount(0);
    await expect(movie.locator(".media-poster-progress")).toBeVisible();
  });
  test("Windows native failure starts compatible browser playback after shutdown", async ({
    page,
  }) => {
    await signIn(page);
    await openScreen(page, "Music");
    await page
      .getByRole("region", { name: "Music library", exact: true })
      .locator("article")
      .filter({ has: page.getByRole("heading", { name: "Test Album", exact: true }) })
      .getByRole("button", { name: /^Open / })
      .click();
    await page.evaluate(() => {
      const calls: Array<{ command: string; args: Record<string, unknown> }> = [];
      Object.assign(window, {
        nativeCalls: calls,
        __TAURI_INTERNALS__: {
          invoke: async (command: string, args: Record<string, unknown>) => {
            if (command.startsWith("plugin:window|")) return null;
            if (command === "windows_updates_available") return false;
            calls.push({ command, args });
            if (command === "load_player") throw new Error("Native player unavailable");
            if (command === "control_player" && args.action === "stop") return;
            throw new Error(`Unexpected native command: ${command}`);
          },
        },
      });
    });
    await page.getByRole("button", { name: "Play album", exact: true }).click();
    await expect(page.locator("audio")).toBeAttached();
    await expect(async () => {
      expect(
        await page.locator("audio").evaluate((audio) => (audio as HTMLAudioElement).currentTime),
      ).toBeGreaterThan(0.1);
    }).toPass({ timeout: 65000 });
    await openDockExtras(page.getByRole("region", { name: "Now playing", exact: true }));
    await page.getByText("Playback details", { exact: true }).click();
    await expect(page.getByText("Browser", { exact: true })).toBeVisible();
    await expect(page.getByText("Native player unavailable", { exact: true })).toBeVisible();
    expect(
      await page.evaluate(() =>
        (
          window as unknown as {
            nativeCalls: Array<{ command: string; args: { action?: string } }>;
          }
        ).nativeCalls.map(({ command, args }) => [command, args.action]),
      ),
    ).toEqual([
      ["load_player", undefined],
      ["control_player", "stop"],
    ]);
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(page.locator("audio")).toHaveCount(0);
  });
  test("audio and subtitle changes preserve playback position and cancel replaced sessions", async ({
    page,
  }) => {
    test.setTimeout(240000);
    await signIn(page);
    await playFromCard(page, ownMovieCard(page));
    const dialog = videoPlayer(page);
    await openPlayerTracks(dialog);
    const ready = subtitleChoices(dialog).getByRole("radio", { name: "Off", exact: true });
    await expect(ready).toBeEnabled({ timeout: 65000 });
    await page.locator("video").evaluate((node) => {
      (node as HTMLVideoElement).currentTime = 3;
    });
    const changed = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback-sessions") &&
        response.request().method() === "POST",
    );
    await audioChoices(dialog)
      .getByRole("radio", { name: /Spanish/ })
      .click();
    const audioSession = await (await changed).json();
    expect(audioSession.plan.mode).toBe("remux");
    expect(audioSession.plan.videoCodec).toBe("h264");
    expect(audioSession.plan.audioTrack).toBe(2);
    await expect(ready).toBeEnabled({ timeout: 65000 });
    await expect(audioChoices(dialog).getByRole("radio", { name: /Spanish/ })).toBeChecked();
    await expect(async () => {
      expect(
        await page.locator("video").evaluate((node) => (node as HTMLVideoElement).currentTime),
      ).toBeGreaterThanOrEqual(3);
    }).toPass({ timeout: 65000 });
    const subtitles = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback-sessions") &&
        response.request().method() === "POST",
    );
    await subtitleChoices(dialog)
      .getByRole("radio", { name: /English.*Text/ })
      .click();
    const subtitleSession = await (await subtitles).json();
    expect(subtitleSession.plan.subtitleTrack).toBe(3);
    expect(subtitleSession.subtitleUrl).toContain("/subtitles.vtt?ticket=");
    await expect(ready).toBeEnabled({ timeout: 65000 });
    await expect
      .poll(async () => (await page.request.get(subtitleSession.subtitleUrl)).status(), {
        timeout: 65000,
      })
      .toBe(200);
    const text = await page.request.get(subtitleSession.subtitleUrl);
    expect(await text.text()).toContain("First subtitle");
    expect((await page.request.get(audioSession.mediaUrl)).status()).toBe(404);
    await expect(async () => {
      const visible = await page
        .locator("video")
        .evaluate((node) =>
          Array.from((node as HTMLVideoElement).textTracks).some(
            (track) => track.mode === "hidden" && (track.cues?.length ?? 0) > 0,
          ),
        );
      expect(visible).toBe(true);
    }).toPass({ timeout: 65000 });
    await ready.click();
    await expect(ready).toBeEnabled({ timeout: 65000 });
    await expect(ready).toBeChecked();
    expect((await page.request.get(subtitleSession.subtitleUrl)).status()).toBe(404);
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    await expect(dialog).toHaveCount(0);
  });
  test("external captions and subtitle delays preserve position and revoke replaced sessions", async ({
    page,
  }) => {
    test.setTimeout(360000);
    await signIn(page);
    await playFromCard(page, ownMovieCard(page));
    const dialog = videoPlayer(page);
    await openPlayerTracks(dialog);
    const subtitles = subtitleChoices(dialog).getByRole("radio", { name: "Off", exact: true });
    await expect(subtitles).toBeEnabled({ timeout: 65000 });
    await page.locator("video").evaluate((node) => {
      const video = node as HTMLVideoElement;
      video.pause();
      video.currentTime = 1;
    });
    const nextSession = () =>
      page.waitForResponse(
        (response) =>
          response.url().endsWith("/api/v1/playback-sessions") &&
          response.request().method() === "POST",
      );
    const english = audioChoices(dialog).getByRole("radio", { name: /English/ });
    if (!(await english.isChecked())) {
      const restored = nextSession();
      await english.click();
      await restored;
      await expect(subtitles).toBeEnabled({ timeout: 65000 });
      await page.locator("video").evaluate((node) => {
        const video = node as HTMLVideoElement;
        video.pause();
        video.currentTime = 1;
      });
    }
    const forced = subtitleChoices(dialog).getByRole("radio", {
      name: /Synthetic Movie\.en\.forced\.srt/,
    });
    if (await forced.isChecked()) {
      const cleared = nextSession();
      await subtitles.click();
      await cleared;
      await expect(subtitles).toBeEnabled({ timeout: 65000 });
      await page.locator("video").evaluate((node) => {
        const video = node as HTMLVideoElement;
        video.pause();
        video.currentTime = 1;
      });
    }
    let response = nextSession();
    await forced.click();
    const external = await (await response).json();
    expect(external.plan.mode).toBe("direct");
    expect(external.plan.subtitleTrack).toBeNull();
    expect(external.plan.subtitleFileId).toMatch(/^[a-f0-9-]{36}$/);
    await expect(subtitles).toBeEnabled({ timeout: 65000 });
    await page.locator("video").evaluate((node) => (node as HTMLVideoElement).pause());
    const sessions: string[] = [];
    const countSessions = (request: { url(): string; method(): string }) => {
      if (request.url().endsWith("/api/v1/playback-sessions") && request.method() === "POST")
        sessions.push(request.url());
    };
    page.on("request", countSessions);
    const later = dialog.getByRole("button", { name: "Show subtitles later", exact: true });
    await later.click();
    await later.click();
    await later.click();
    await expect(dialog.getByLabel("Subtitle delay value")).toHaveText("+0.3 s");
    await expect(async () => {
      const cues = await page.locator("video").evaluate((node) => {
        const video = node as HTMLVideoElement;
        video.pause();
        const cue = video.textTracks[0]?.cues?.[0];
        return { position: video.currentTime, start: cue?.startTime, end: cue?.endTime };
      });
      expect(cues.position).toBeGreaterThanOrEqual(1);
      expect(cues.start).toBeCloseTo(0.3);
      expect(cues.end).toBeCloseTo(6.3);
    }).toPass({ timeout: 10000 });
    const earlier = dialog.getByRole("button", { name: "Show subtitles earlier", exact: true });
    for (let step = 0; step < 8; step++) await earlier.click();
    await expect(dialog.getByLabel("Subtitle delay value")).toHaveText("-0.5 s");
    await expect(async () => {
      const cue = await page
        .locator("video")
        .evaluate((node) => (node as HTMLVideoElement).textTracks[0]?.cues?.[0]?.endTime);
      expect(cue).toBeCloseTo(5.5);
    }).toPass({ timeout: 10000 });
    await dialog.getByRole("button", { name: "Reset", exact: true }).click();
    await expect(dialog.getByLabel("Subtitle delay value")).toHaveText("0.0 s");
    page.off("request", countSessions);
    expect(sessions).toEqual([]);
    await page.locator("video").evaluate((node) => (node as HTMLVideoElement).pause());
    response = nextSession();
    await subtitleChoices(dialog)
      .getByRole("radio", { name: /Synthetic Movie\.es\.sdh\.vtt/ })
      .click();
    const positioned = await (await response).json();
    expect(positioned.plan.subtitleOffsetMs).toBe(0);
    await expect(subtitles).toBeEnabled({ timeout: 65000 });
    await expect
      .poll(async () => (await page.request.get(positioned.subtitleUrl)).status(), {
        timeout: 30000,
      })
      .toBe(200);
    const positionedText = await (await page.request.get(positioned.subtitleUrl)).text();
    expect(positionedText).toContain(
      "positioned\n00:00:00.000 --> 00:00:10.000 line:20% position:40%",
    );
    expect(positionedText).toContain("First <00:00:02.000><i>Second</i>");
    await expect(async () => {
      const cue = await page.locator("video").evaluate((node) => {
        const value = (node as HTMLVideoElement).textTracks[0]?.cues?.[0] as VTTCue | undefined;
        return value && { id: value.id, line: value.line, position: value.position };
      });
      expect(cue).toEqual({ id: "positioned", line: 20, position: 40 });
    }).toPass({ timeout: 10000 });
    await expect(
      subtitleChoices(dialog).getByRole("radio", { name: /Synthetic Movie\.ja\.ass.*Unavailable/ }),
    ).toBeDisabled();
    await expect(dialog.getByRole("alert")).toHaveCount(0);
    response = nextSession();
    await subtitles.click();
    const finalPlayback = await (await response).json();
    await expect(subtitles).toBeEnabled({ timeout: 65000 });
    await expect(dialog.getByLabel("Subtitle delay value")).toHaveCount(0);
    await expect
      .poll(async () => (await page.request.get(positioned.subtitleUrl)).status())
      .toBe(404);
    const closing = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/playback-sessions/${finalPlayback.sessionId}/progress`) &&
        response.request().method() === "POST",
      { timeout: 15000 },
    );
    await dialog.getByRole("button", { name: "Close player", exact: true }).click();
    expect((await closing).status()).toBe(200);
    await expect(dialog).toHaveCount(0);
  });
  test("protected lock clears playback and removes search results", async ({ page }) => {
    await signIn(page);
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Account");
    await page.getByRole("button", { name: /^(Set|Change) PIN$/ }).click();
    await page.getByLabel("New PIN", { exact: true }).fill("87654321");
    const pinChanged = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/settings/protected-pin") &&
        response.request().method() === "PUT",
    );
    await page.getByRole("button", { name: "Save PIN", exact: true }).click();
    expect((await pinChanged).status()).toBe(200);
    await expect(page.getByLabel("New PIN", { exact: true })).toHaveCount(0);
    await page.getByRole("button", { name: "Home", exact: true }).click();
    await page.getByRole("button", { name: "Unlock protected libraries", exact: true }).click();
    await page.getByLabel("PIN", { exact: true }).fill("87654321");
    await page.getByRole("button", { name: "Unlock", exact: true }).click();
    await expect(
      page.getByRole("button", { name: "Hide protected libraries", exact: true }),
    ).toBeVisible();
    await openScreen(page, "Movies");
    const privateItem = moviePoster(page, "Private Fixture");
    await expect(privateItem).toBeVisible();
    await playFromCard(page, privateItem);
    const privateDialog = videoPlayer(page);
    await expect(privateDialog).toBeVisible();
    await openPlayerTracks(privateDialog);
    const privateOff = subtitleChoices(privateDialog).getByRole("radio", {
      name: "Off",
      exact: true,
    });
    await expect(privateOff).toBeEnabled({ timeout: 65000 });
    const selected = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback-sessions") &&
        response.request().method() === "POST",
    );
    await subtitleChoices(privateDialog)
      .getByRole("radio", { name: /English.*Text/ })
      .click();
    const privatePlayback = await (await selected).json();
    await expect(privateOff).toBeEnabled({ timeout: 65000 });
    await expect(async () => {
      expect(
        await page
          .locator("video")
          .evaluate((node) =>
            Array.from((node as HTMLVideoElement).textTracks).some(
              (track) => track.mode === "hidden" && (track.cues?.length ?? 0) > 0,
            ),
          ),
      ).toBe(true);
    }).toPass({ timeout: 65000 });
    const lock = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/protected-libraries/lock") &&
        response.request().method() === "POST",
    );
    await privateDialog
      .getByRole("button", { name: "Hide protected libraries", exact: true })
      .click();
    expect((await lock).status()).toBe(200);
    await expect(privateDialog).toHaveCount(0);
    await expect(page.getByText("Private Fixture", { exact: true })).toHaveCount(0);
    expect((await page.request.get(privatePlayback.subtitleUrl)).status()).toBe(404);
    await expect(page.locator("video, track")).toHaveCount(0);
  });
  test("protected expiry clears playback despite a changed client clock", async ({ page }) => {
    await signIn(page);
    await openScreen(page, "Movies");
    const identity = await (await page.request.get("/api/v1/me")).json();
    const schema = process.env.MEDIA_DB_SCHEMA!;
    if (!/^e2e_[a-f0-9]{16}$/.test(schema)) throw new Error("Invalid test schema");
    const database = new pg.Client({
      host: process.env.DB_HOST,
      port: Number(process.env.DB_PORT),
      database: process.env.DB_NAME,
      user: process.env.DB_USERNAME,
      password: process.env.DB_PASSWORD,
    });
    await database.connect();
    try {
      await database.query(
        `UPDATE ${schema}.sessions SET unlocked_until=clock_timestamp()+interval '8 seconds' WHERE id=$1`,
        [identity.sessionId],
      );
    } finally {
      await database.end();
    }
    await page.reload();
    const privateItem = moviePoster(page, "Private Fixture");
    await expect(privateItem).toBeVisible();
    await page.evaluate(() => {
      Date.now = () => 0;
    });
    const playback = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/playback-sessions") &&
        response.request().method() === "POST",
    );
    await playFromCard(page, privateItem);
    const media = await (await playback).json();
    await expect(videoPlayer(page)).toBeVisible();
    expect(await page.evaluate(() => navigator.mediaSession.metadata)).toBeNull();
    await expect(videoPlayer(page)).toHaveCount(0, { timeout: 15000 });
    await expect(page.getByText("Private Fixture", { exact: true })).toHaveCount(0);
    expect((await page.request.get(media.mediaUrl)).status()).toBe(404);
  });
  test("metadata edits, field locks, and history restoration persist", async ({ page }) => {
    await signIn(page);
    const movie = ownMovieCard(page);
    await cardAction(page, movie, "Edit metadata");
    const editor = page.getByRole("dialog", { name: "Edit metadata", exact: true });
    await editor.getByLabel("Title", { exact: true }).fill("Renamed Movie");
    await editor.getByLabel("Overview", { exact: true }).fill("Local movie overview");
    await editor.getByLabel("Year", { exact: true }).fill("2025");
    await editor.getByLabel("Lock title", { exact: true }).check();
    const saved = page.waitForResponse(
      (response) =>
        response.request().method() === "PATCH" &&
        /\/api\/v1\/items\/[^/]+$/.test(new URL(response.url()).pathname),
    );
    await editor.getByRole("button", { name: "Save metadata", exact: true }).click();
    expect((await saved).status()).toBe(200);
    await expect(editor.getByRole("button", { name: "Save metadata", exact: true })).toBeEnabled();
    await editor.getByRole("button", { name: "Close metadata", exact: true }).click();
    const renamed = shelfCard(page, "movies", "Renamed Movie");
    await expect(renamed).toBeVisible();
    await page.reload();
    await cardAction(page, renamed, "Edit metadata");
    await expect(editor.getByLabel("Title", { exact: true })).toHaveValue("Renamed Movie");
    await expect(editor.getByLabel("Lock title", { exact: true })).toBeChecked();
    await editor.getByRole("button", { name: "History", exact: true }).click();
    await expect(
      editor
        .getByRole("row")
        .filter({ has: page.getByRole("cell", { name: "Title", exact: true }) }),
    ).toContainText("Your edits");
    await editor
      .getByRole("button", { name: "Restore Synthetic Movie", exact: true })
      .first()
      .click();
    await expect(editor.getByLabel("Title", { exact: true })).toHaveValue("Synthetic Movie");
    await expect(editor.getByLabel("Lock title", { exact: true })).not.toBeChecked();
    await editor.getByRole("button", { name: "Close metadata", exact: true }).click();
    await expect(movie).toBeVisible();
  });
  test("configured provider metadata merges from cache and records its source", async ({
    page,
  }) => {
    await providerMetadataWorkflow(page);
  });
  test("artists and albums play an ordered queue of actual tracks", async ({ page }) => {
    await signIn(page);
    await openScreen(page, "Music");
    const library = page.getByRole("region", { name: "Music library", exact: true });
    await expect(library.getByRole("heading", { name: "Test Album", exact: true })).toBeVisible();
    await library.getByRole("button", { name: "Test Artist", exact: true }).click();
    await expect(library.getByRole("button", { name: /^Open / })).toBeEnabled();
    await library.getByRole("button", { name: /^Open / }).click();
    await expect(library.getByRole("button", { name: "Play album", exact: true })).toBeEnabled();
    const titles = await library.locator(".album-track").allTextContents();
    expect(titles[0]).toContain("Synthetic Track");
    expect(titles[1]).toContain("Second Track");
    await library.getByRole("button", { name: "Play album", exact: true }).click();
    await expect(nowPlaying(page, "Synthetic Track")).toBeVisible();
    await expect(async () => {
      expect(
        await page.locator("audio").evaluate((node) => (node as HTMLAudioElement).currentTime),
      ).toBeGreaterThan(0.1);
    }).toPass({ timeout: 65000 });
    await page.getByRole("button", { name: "Next track", exact: true }).click();
    await expect(nowPlaying(page, "Second Track")).toBeVisible();
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Queue", exact: true })
      .click();
    await page
      .getByRole("region", { name: "Queue", exact: true })
      .getByRole("button", { name: "Clear queue", exact: true })
      .click();
    await expect(page.getByLabel("Queue position", { exact: true })).toHaveCount(0);
    await page
      .getByRole("navigation", { name: "Music views", exact: true })
      .getByRole("button", { name: "Albums", exact: true })
      .click();
    await library.getByRole("button", { name: "Back to albums", exact: true }).click();
    await expect(library.getByRole("button", { name: /^Open / })).toBeEnabled();
  });
  test("music playlists persist and contain real tracks", async ({ page }) => {
    await signIn(page);
    await openScreen(page, "Music");
    const navigation = page.getByRole("navigation", { name: "Music views", exact: true });
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    const playlists = page.getByRole("region", { name: "Playlists", exact: true });
    await playlists.getByRole("button", { name: "Create playlist", exact: true }).click();
    const form = page.getByRole("form", { name: "Create playlist", exact: true });
    await form.getByLabel("Playlist name", { exact: true }).fill("Evening");
    await form.getByRole("button", { name: "Create playlist", exact: true }).click();
    await expect(playlists.getByRole("heading", { name: "Evening", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Add tracks", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Synthetic Track", exact: true })).toBeVisible();
    const track = page
      .locator("li")
      .filter({ has: page.getByRole("heading", { name: "Synthetic Track", exact: true }) });
    await track.getByRole("button", { name: "Add to playlist", exact: true }).click();
    await expect(
      track.getByRole("button", { name: "Add to playlist", exact: true }),
    ).toBeDisabled();
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    await expect(
      page.getByRole("list", { name: "Playlist tracks", exact: true }).getByRole("listitem"),
    ).toHaveText([/Synthetic Track/]);
    await page.reload();
    await openScreen(page, "Music");
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    await playlists.getByRole("button", { name: "Evening", exact: true }).click();
    const playlistTracks = page.getByRole("list", { name: "Playlist tracks", exact: true });
    await expect(playlistTracks.getByRole("listitem")).toHaveText([/Synthetic Track/]);
    await playlistTracks
      .getByRole("button", { name: "More for Synthetic Track", exact: true })
      .click();
    await page.getByRole("menuitem", { name: "Remove from playlist", exact: true }).click();
    await expect(playlistTracks.getByRole("listitem")).toHaveCount(0);
    await page.getByRole("button", { name: "Add tracks", exact: true }).click();
    await expect(track.getByRole("button", { name: "Add to playlist", exact: true })).toBeEnabled();
    await navigation.getByRole("button", { name: "Playlists", exact: true }).click();
    await page.getByRole("button", { name: "Delete playlist", exact: true }).click();
    await respondToConfirmation(page, true);
    await expect(playlists.getByRole("heading", { name: "Evening", exact: true })).toHaveCount(0);
    await expect(playlists.getByRole("button", { name: "Evening", exact: true })).toHaveCount(0);
  });
  test("music queue plays audio, advances on completion, and restores repeat and shuffle", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      const actions = new Map<MediaSessionAction, MediaSessionActionHandler>();
      Object.assign(window, { mediaActions: actions });
      const original = MediaSession.prototype.setActionHandler;
      MediaSession.prototype.setActionHandler = function (action, handler) {
        original.call(this, action, handler);
        if (handler) actions.set(action, handler);
        else actions.delete(action);
      };
    });
    await signIn(page);
    await openScreen(page, "Music");
    const navigation = page.getByRole("navigation", { name: "Music views", exact: true });
    await navigation.getByRole("button", { name: "Queue", exact: true }).click();
    const queue = page.getByRole("region", { name: "Queue", exact: true });
    await queue.getByRole("button", { name: "Refresh queue", exact: true }).click();
    await expect(queue.getByRole("button", { name: "Refresh queue", exact: true })).toBeEnabled();
    const clear = queue.getByRole("button", { name: "Clear queue", exact: true });
    if (await clear.count()) await clear.click();
    await expect(queue.getByLabel("Queue position", { exact: true })).toHaveCount(0);
    await navigation.getByRole("button", { name: "Tracks", exact: true }).click();
    for (const title of ["Synthetic Track", "Second Track"]) {
      const track = page
        .locator("li")
        .filter({ has: page.getByRole("heading", { name: title, exact: true }) });
      await track.getByRole("button", { name: `More for ${title}`, exact: true }).click();
      await page.getByRole("menuitem", { name: "Add to queue", exact: true }).click();
      await expect(page.getByRole("menu")).toHaveCount(0);
    }
    await navigation.getByRole("button", { name: "Queue", exact: true }).click();
    await expect(page.getByLabel("Queue position", { exact: true })).toHaveText("1 / 2");
    const queuedTracks = async (parameters: string) =>
      (await page.request.get(`/api/v1/music-queue-tracks?${parameters}`)).json();
    const firstTracks = await queuedTracks("limit=1");
    expect(firstTracks.items.map((item: { title: string }) => item.title)).toEqual([
      "Synthetic Track",
    ]);
    const lastTracks = await queuedTracks(`limit=1&cursor=${firstTracks.nextCursor}`);
    expect(lastTracks.items.map((item: { title: string }) => item.title)).toEqual(["Second Track"]);
    expect(lastTracks.nextCursor).toBeNull();
    await queue.getByRole("button", { name: "Play queue", exact: true }).click();
    await expect(nowPlaying(page, "Synthetic Track")).toBeVisible();
    await expect(async () => {
      expect(
        await page.locator("audio").evaluate((audio) => (audio as HTMLAudioElement).currentTime),
      ).toBeGreaterThan(0.1);
    }).toPass({ timeout: 65000 });
    await page.locator("audio").evaluate((audio) => {
      const element = audio as HTMLAudioElement;
      element.currentTime = element.duration - 0.15;
    });
    await expect(nowPlaying(page, "Second Track")).toBeVisible();
    await expect(page.getByLabel("Queue position", { exact: true })).toHaveText("2 / 2");
    expect((await queuedTracks("limit=5")).items).toHaveLength(1);
    const queued = await (await page.request.get("/api/v1/music-queues/current")).json();
    const completedTrack = await (
      await page.request.get(`/api/v1/items/${queued.items[0]}`)
    ).json();
    expect(completedTrack.revision).toBeGreaterThan(0);
    await expect(async () => {
      expect(
        await page.locator("audio").evaluate((audio) => (audio as HTMLAudioElement).currentTime),
      ).toBeGreaterThan(0.1);
    }).toPass({ timeout: 65000 });
    await page.getByRole("button", { name: "Previous track", exact: true }).click();
    await expect(nowPlaying(page, "Synthetic Track")).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as unknown as {
              mediaActions: Map<MediaSessionAction, MediaSessionActionHandler>;
            }
          ).mediaActions.has("nexttrack"),
        ),
      )
      .toBe(true);
    await page.evaluate(() => {
      const actions = (
        window as unknown as { mediaActions: Map<MediaSessionAction, MediaSessionActionHandler> }
      ).mediaActions;
      const next = actions.get("nexttrack");
      if (!next) throw new Error("Next-track media action is missing");
      next({ action: "nexttrack" });
    });
    await expect(nowPlaying(page, "Second Track")).toBeVisible();
    await expect(async () => {
      expect(
        await page.locator("audio").evaluate((audio) => (audio as HTMLAudioElement).currentTime),
      ).toBeGreaterThan(0.1);
    }).toPass({ timeout: 65000 });
    await page.locator("audio").evaluate((audio) => {
      const element = audio as HTMLAudioElement;
      element.currentTime = element.duration - 0.15;
    });
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect
      .poll(() => page.evaluate(() => navigator.mediaSession.metadata === null), {
        timeout: 15000,
      })
      .toBe(true);
    expect(
      await page.evaluate(
        () =>
          (
            window as unknown as {
              mediaActions: Map<MediaSessionAction, MediaSessionActionHandler>;
            }
          ).mediaActions.size,
      ),
    ).toBe(0);
    await queue.getByRole("combobox", { name: "Repeat", exact: true }).selectOption("one");
    await expect(queue.getByRole("combobox", { name: "Repeat", exact: true })).toBeEnabled();
    await queue.getByRole("button", { name: "Play queue", exact: true }).click();
    await expect(async () => {
      expect(
        await page.locator("audio").evaluate((audio) => (audio as HTMLAudioElement).currentTime),
      ).toBeGreaterThan(0.1);
    }).toPass({ timeout: 65000 });
    const oldSession = await page.locator("audio").getAttribute("src");
    await page.locator("audio").evaluate((audio) => {
      const element = audio as HTMLAudioElement;
      element.currentTime = element.duration - 0.15;
    });
    await expect(page.locator("audio")).not.toHaveAttribute("src", oldSession!);
    await expect(nowPlaying(page, "Second Track")).toBeVisible();
    await page.getByRole("button", { name: "Close player", exact: true }).click();
    await queue.getByRole("combobox", { name: "Repeat", exact: true }).selectOption("all");
    await expect(queue.getByLabel("Shuffle", { exact: true })).toBeEnabled();
    await queue.getByLabel("Shuffle", { exact: true }).click();
    await expect(queue.getByLabel("Shuffle", { exact: true })).toBeChecked();
    await expect(queue.getByLabel("Shuffle", { exact: true })).toBeEnabled();
    const persisted = await (await page.request.get("/api/v1/music-queues/current")).json();
    expect(persisted.items).toHaveLength(2);
    expect(persisted.repeatMode).toBe("all");
    expect(persisted.shuffle).toBe(true);
    await page.reload();
    await openScreen(page, "Music");
    await navigation.getByRole("button", { name: "Queue", exact: true }).click();
    await expect(queue.getByRole("combobox", { name: "Repeat", exact: true })).toHaveValue("all");
    await expect(queue.getByLabel("Shuffle", { exact: true })).toBeChecked();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await queue.getByRole("button", { name: "Clear queue", exact: true }).click();
    await expect(queue.getByRole("button", { name: "Play queue", exact: true })).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
  });
  test("request approval and child-account isolation", async ({ page }) => {
    await signIn(page);
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Users");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    const accountForm = page.getByRole("form", { name: "Create account", exact: true });
    await accountForm.getByLabel("Name", { exact: true }).fill("e2e-viewer");
    await accountForm.getByRole("button", { name: "Create account", exact: true }).click();
    await expect(accountForm).toHaveCount(0);
    await expect(page.getByRole("alert")).toHaveCount(0);
    const accounts: { id: string; name: string }[] = (
      await (await page.request.get("/api/v1/accounts?limit=100")).json()
    ).items;
    const viewerEmail = `${accounts.find((account) => account.name === "e2e-viewer")!.id}@example.test`;
    const viewerLink = await recoveryLink(viewerEmail, "e2e-viewer");
    await signOut(page);
    await expect(
      page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
    ).toBeVisible();
    await page.goto(viewerLink);
    await expect(page.getByRole("navigation", { name: "Main", exact: true })).toBeVisible();
    const viewer = await (await page.request.get("/api/v1/me")).json();
    expect(
      (
        await page.request.put(`/api/v1/integrations/${randomUUID()}/enabled`, {
          headers: { "X-CSRF-Token": viewer.csrf },
          data: { enabled: false },
        })
      ).status(),
    ).toBe(403);
    await expect(
      page.getByRole("button", { name: "Unlock protected libraries", exact: true }),
    ).toHaveCount(0);
    await openScreen(page, "Requests");
    const requestForm = await openRequestForm(page);
    await requestForm.getByLabel("Title", { exact: true }).fill("Requested Film");
    await requestForm.getByRole("button", { name: "Request", exact: true }).click();
    await expect(page.getByText("Waiting for approval", { exact: true })).toBeVisible();
    await signOut(page);
    await expect(
      page.getByRole("heading", { name: "Sign in to Foxytail", exact: true }),
    ).toBeVisible();
    await signIn(page);
    await openScreen(page, "Requests");
    const requested = page.locator("li").filter({
      has: page.getByRole("heading", { name: "Requested Film", exact: true }),
    });
    await requested.getByRole("button", { name: "Approve", exact: true }).click();
    await expect(requested.getByText("Waiting to search", { exact: true })).toBeVisible();
  });
  test("device-code consent, replay prevention and revocation", async ({ page, request }) => {
    await signIn(page);
    const challenge = await (
      await request.post("/oauth/device_authorization", {
        form: { client_id: "foxytail-tv", device_name: "Playwright TV", scope: "playback" },
      })
    ).json();
    const exchange = () =>
      request.post("/oauth/token", {
        form: {
          client_id: "foxytail-tv",
          grant_type: "urn:ietf:params:oauth:grant-type:device_code",
          device_code: challenge.device_code,
        },
      });
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Devices");
    await page.getByRole("button", { name: "Pair device", exact: true }).click();
    const pairing = page.getByRole("dialog", { name: "Pair device", exact: true });
    await page.getByLabel("Device code", { exact: true }).fill(challenge.user_code);
    await page.getByRole("button", { name: "Review device", exact: true }).click();
    await expect(page.getByText("Playwright TV", { exact: true })).toBeVisible();
    const approval = page.waitForResponse(
      (response) =>
        response.url().endsWith("/api/v1/device-pairings/approve") &&
        response.request().method() === "POST",
    );
    await page.getByRole("button", { name: "Approve device", exact: true }).click();
    expect((await approval).status()).toBe(200);
    await expect(page.getByRole("button", { name: "Approve device", exact: true })).toHaveCount(0);
    const issued = await exchange();
    expect(issued.status()).toBe(200);
    const approved = await issued.json();
    const pairedHeaders = { Authorization: `Bearer ${approved.access_token}` };
    expect((await (await request.get("/api/v1/me", { headers: pairedHeaders })).json()).admin).toBe(
      false,
    );
    expect((await request.get("/api/v1/integrations", { headers: pairedHeaders })).status()).toBe(
      403,
    );
    expect((await exchange()).status()).toBe(400);
    await pairing.getByRole("button", { name: "Close", exact: true }).click();
    await page.getByRole("button", { name: "Refresh devices", exact: true }).click();
    const device = page.locator("li").filter({ hasText: "Playwright TV" });
    const revocation = page.waitForResponse(
      (response) =>
        response.url().includes("/api/v1/devices/") && response.request().method() === "DELETE",
    );
    await device.getByRole("button", { name: "Revoke device", exact: true }).click();
    await respondToConfirmation(page, true);
    expect((await revocation).status()).toBe(204);
    await expect(device).toHaveCount(0);
    expect(
      (
        await request.get("/api/v1/items", {
          headers: { Authorization: `Bearer ${approved.access_token}` },
        })
      ).status(),
    ).toBe(401);
  });
  test("server QR and offline server chooser", async ({ page }) => {
    await signIn(page);
    await openScreen(page, "Settings");
    await openSettingsPage(page, "Server");
    await page.getByRole("button", { name: "Show QR", exact: true }).click();
    await expect(page.getByAltText("Server address QR code")).toBeVisible();
    await page.getByRole("button", { name: "Test connection", exact: true }).click();
    await expect(
      page.getByRole("status").filter({ hasText: /^Server is reachable\.$/ }),
    ).toBeVisible();
    await page.context().setOffline(true);
    try {
      await changeServer(page);
      await expect(
        page.getByRole("heading", { name: "Connect to server", exact: true }),
      ).toBeVisible();
      await expect(
        page.getByRole("textbox", { name: "Server address", exact: true }),
      ).toBeEnabled();
    } finally {
      await page.context().setOffline(false);
    }
  });
  test("account switching rejects old queue requests and playback tickets", async ({ page }) => {
    await page.goto("/");
    await enterCredentials(page);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Home", exact: true })).toBeVisible();
    const identity = await (await page.request.get("/api/v1/me")).json();
    const headers = { "X-CSRF-Token": identity.csrf };
    await withMusicLibrary(page, "Profile scope music", async () => {
      {
        const account = await createAccount(page, identity.csrf, {
          name: "Queue scope verification",
          adult: true,
        });
        const libraries = (await (await page.request.get("/api/v1/libraries?limit=100")).json())
          .items;
        const library = libraries.find(
          (value: { name: string }) => value.name === "Profile scope music",
        );
        expect(library).toBeTruthy();
        const catalog = await (
          await page.request.get(`/api/v1/items?libraryId=${library.id}`)
        ).json();
        const track = catalog.items.find((item: { kind: string }) => item.kind === "music");
        expect(track).toBeTruthy();
        const session = await page.request.post("/api/v1/playback-sessions", {
          headers,
          data: {
            itemId: track.id,
            musicOnly: true,
            capabilities: {
              containers: ["flac"],
              audioCodecs: ["flac"],
              videoCodecs: [],
              hdr: false,
              maxBitrate: 0,
              maxWidth: 1920,
              maxHeight: 1080,
            },
          },
        });
        expect(session.ok()).toBe(true);
        const playback = await session.json();
        expect((await page.request.get(playback.mediaUrl)).ok()).toBe(true);
        await switchAccount(page, account);
        await expect
          .poll(async () => (await (await page.request.get("/api/v1/me")).json()).accountId)
          .toBe(account.id);
        expect((await page.request.get(playback.mediaUrl)).status()).toBe(404);
        const staleHeaders = { ...headers, "X-Foxytail-Profile": identity.profileId };
        expect(
          (
            await page.request.get("/api/v1/music-queues/current", { headers: staleHeaders })
          ).status(),
        ).toBe(409);
        const stale = await page.request.put("/api/v1/music-queues/current", {
          headers: staleHeaders,
          data: { items: [track.id], position: 0, repeatMode: "off", shuffle: false, revision: 0 },
        });
        expect(stale.status()).toBe(409);
        expect((await stale.json()).reason).toBe("session_changed");
        const queue = await (await page.request.get("/api/v1/music-queues/current")).json();
        expect(queue.items).toEqual([]);
        expect(queue.revision).toBe(0);
      }
    });
  });
});
