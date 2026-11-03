import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium, expect } from "@playwright/test";

const directory = path.resolve("test-results/windows-borderless", randomUUID());
await mkdir(directory, { recursive: true });
console.log(`Windows borderless verification: ${directory}`);
const results = [];
let browser;
let page;
try {
  browser = await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL ?? "msedge",
    headless: true,
  });
  page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const calls = [];
  let maximized = false;
  await page.exposeFunction("testWindowInvoke", (command) => {
    calls.push(command);
    if (command === "plugin:window|is_maximized") return maximized;
    if (command === "plugin:window|toggle_maximize") maximized = !maximized;
    return null;
  });
  await page.addInitScript(() => {
    window.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: "main" } },
      invoke: window.testWindowInvoke,
      transformCallback: () => 0,
    };
    window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
  });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(process.env.LIVE_WEB_ORIGIN ?? "http://127.0.0.1:43992/");
  await expect(page.getByRole("heading", { name: "Connect to server" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Minimize window" })).toBeVisible();
  await page.getByRole("button", { name: "Maximize window" }).click();
  await expect(page.getByRole("button", { name: "Restore window" })).toBeVisible();
  await page.getByRole("button", { name: "Restore window" }).click();
  await expect(page.getByRole("button", { name: "Maximize window" })).toBeVisible();
  await page.locator(".window-title").dblclick();
  await expect(page.getByRole("button", { name: "Restore window" })).toBeVisible();
  assert(calls.includes("plugin:window|start_dragging"));
  results.push("titlebar drag and window-control commands through the mocked native bridge");

  await page.getByRole("button", { name: "Appearance", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Minimize window" }),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: "Close", exact: true }).click();
  results.push("window controls remain accessible in dialogs");

  await page.evaluate(async () => {
    const entry = await (await fetch("/src/main.tsx")).text();
    const { default: React } = await import(entry.match(/"([^"]*\/react\.js[^"]*)"/)[1]);
    const {
      default: { createRoot },
    } = await import(entry.match(/"([^"]*\/react-dom_client\.js[^"]*)"/)[1]);
    const { PlayerSurface } = await import("/src/PlayerSurface.tsx");
    const { PlayerControls } = await import("/src/PlayerControls.tsx");
    const { readPlayerPreferences } = await import("/src/playerPreferences.ts");
    const render = React.createElement;
    function Harness() {
      const media = React.useRef(null);
      const adaptive = React.useRef(null);
      const [playing, setPlaying] = React.useState(true);
      const [loading, setLoading] = React.useState(true);
      const [error, setError] = React.useState("");
      const [preferences, setPreferences] = React.useState(readPlayerPreferences);
      window.borderlessTest = { setLoading, setError };
      React.useEffect(() => {
        if (!playing) return;
        const canvas = document.createElement("canvas");
        canvas.width = 640;
        canvas.height = 360;
        const context = canvas.getContext("2d");
        const draw = () => {
          context.fillStyle = "#20334a";
          context.fillRect(0, 0, canvas.width, canvas.height);
          context.fillStyle = "#e96d35";
          context.fillRect((performance.now() / 10) % 600, 150, 40, 40);
        };
        draw();
        const timer = setInterval(draw, 33);
        const stream = canvas.captureStream(30);
        media.current.srcObject = stream;
        void media.current.play().then(
          () => setLoading(false),
          (error) => setError(error.message),
        );
        return () => {
          clearInterval(timer);
          stream.getTracks().forEach((track) => track.stop());
        };
      }, [playing]);
      if (!playing) return null;
      return render(
        PlayerSurface,
        {
          title: "Borderless playback",
          music: false,
          element: media,
          keepControlsVisible: loading || Boolean(error),
          onClose: () => setPlaying(false),
        },
        render(
          "div",
          { className: "player-feedback" },
          error && render("p", { role: "alert" }, error),
        ),
        render(
          "div",
          { className: "player-viewport" },
          render("video", { ref: media, muted: true, playsInline: true }),
        ),
        render(PlayerControls, {
          settings: null,
          element: media,
          adaptive,
          session: null,
          ready: !loading,
          preferences,
          onPreferences: setPreferences,
          onSeek: async () => {},
          onError: (error) => setError(String(error)),
        }),
      );
    }
    const host = document.createElement("div");
    document.body.append(host);
    createRoot(host).render(render(Harness));
  });
  const player = page.getByRole("main", { name: "Video player" });
  const video = player.locator("video");
  await expect
    .poll(() => video.evaluate((video) => video.readyState >= 3 && !video.paused))
    .toBe(true);
  await expect(player.locator("[role=alert]")).toHaveCount(0);
  const dimensions = await video.evaluate((video) => ({
    video: { width: video.clientWidth, height: video.clientHeight },
    viewport: { width: innerWidth, height: innerHeight },
  }));
  assert.deepEqual(dimensions.video, dimensions.viewport);
  await video.hover();
  await expect(player).toHaveClass(/player-chrome-hidden/);
  await expect(player.locator(".player-heading")).toHaveCSS("opacity", "0");
  await expect(player.locator(".playback-console")).toHaveCSS("opacity", "0");
  await page.screenshot({ path: path.join(directory, "playing.png") });
  await page.mouse.move(20, 10);
  await expect(player.locator(".player-heading")).toHaveCSS("opacity", "1");
  await expect(player.locator(".playback-console")).toHaveCSS("opacity", "1");
  results.push("video fills the client area; header and controls hide and reappear on hover");

  await page.clock.install();
  await page.clock.fastForward(3000);
  await expect(player).not.toHaveClass(/player-chrome-hidden/);
  await player.getByRole("button", { name: "Pause", exact: true }).click();
  await video.hover();
  await page.clock.fastForward(3000);
  await expect(player).not.toHaveClass(/player-chrome-hidden/);
  await page.screenshot({ path: path.join(directory, "paused.png") });
  results.push("controls stay visible while hovered or paused");

  await player.getByRole("button", { name: "Play", exact: true }).click();
  await video.hover();
  await page.clock.fastForward(3000);
  await expect(player).toHaveClass(/player-chrome-hidden/);
  await player.focus();
  await page.keyboard.press("Tab");
  await expect(player).not.toHaveClass(/player-chrome-hidden/);
  await page.clock.fastForward(3000);
  await expect(player).not.toHaveClass(/player-chrome-hidden/);
  results.push("keyboard navigation reveals and retains the controls");

  await video.click();
  await page.evaluate(() => window.borderlessTest.setLoading(true));
  await page.clock.fastForward(3000);
  await expect(player).not.toHaveClass(/player-chrome-hidden/);
  await page.evaluate(() => {
    window.borderlessTest.setLoading(false);
    window.borderlessTest.setError("Playback verification error");
  });
  await page.clock.fastForward(3000);
  await expect(player).not.toHaveClass(/player-chrome-hidden/);
  await page.evaluate(() => window.borderlessTest.setError(""));
  results.push("loading and error states keep controls available");

  await player.getByRole("button", { name: "Fullscreen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(true);
  await video.hover();
  await page.clock.fastForward(3000);
  await expect(player).toHaveClass(/player-chrome-hidden/);
  await page.mouse.move(20, 10);
  await player.getByRole("button", { name: "Exit fullscreen", exact: true }).click();
  await expect.poll(() => page.evaluate(() => Boolean(document.fullscreenElement))).toBe(false);
  await player.getByRole("button", { name: "Close player", exact: true }).click();
  await expect(player).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Minimize window" })).toBeVisible();
  results.push("fullscreen auto-hide and return to the persistent application header");

  assert.deepEqual(errors, []);
  await page.getByRole("button", { name: "Minimize window" }).click();
  await page.getByRole("button", { name: "Close window" }).click();
  await expect.poll(() => calls).toContain("plugin:window|minimize");
  await expect.poll(() => calls).toContain("plugin:window|close");
  results.push("minimize and close commands");
  await writeFile(
    path.join(directory, "results.json"),
    JSON.stringify({ passed: true, results }, null, 2),
  );
  console.log(JSON.stringify({ directory, results }, null, 2));
} catch (error) {
  if (page && !page.isClosed()) {
    await page.screenshot({ path: path.join(directory, "failure.png") });
    await writeFile(
      path.join(directory, "failure.txt"),
      `${error.stack}\n${await page.locator("body").innerText()}`,
    );
  }
  throw error;
} finally {
  if (browser) await browser.close();
}
