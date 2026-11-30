import assert from "node:assert/strict";
import test from "node:test";
import { ApiError, type Api } from "../packages/sdk/src/index.ts";
import {
  DeviceSettingsSync,
  deviceAmbient,
  devicePlayback,
  localAmbient,
  localPlayback,
  type DeviceSettings,
  type DeviceSettingsSections,
  type LocalPlayback,
} from "../packages/features/src/device-settings.ts";

const language = {
  audioLanguage: "en",
  subtitleLanguage: "",
  forcedSubtitles: false,
};

function playback(bufferBehind: number): LocalPlayback {
  return {
    languages: { movies: language, series: language, anime: language },
    autoplayNext: true,
    skipIntros: false,
    maxQuality: 0,
    subtitleSize: 100,
    subtitlePosition: "bottom",
    subtitleStyle: "outline",
    subtitleColor: "white",
    subtitleFont: "sans-serif",
    bufferAhead: 30,
    bufferBehind,
  };
}

function server(initial: DeviceSettings | null, rejectReports = false) {
  let saved = initial;
  const reports: DeviceSettingsSections[] = [];
  const api = {
    request: async (
      _route: string,
      method: string,
      body?: { settings: DeviceSettingsSections },
    ) => {
      if (method === "GET") return saved;
      if (rejectReports) throw new ApiError("approval_required", 403);
      reports.push(body!.settings);
      saved = {
        platform: "android_tv",
        revision: (saved?.revision ?? 0) + 1,
        settings: { ...saved?.settings, ...body!.settings },
        buffer_limited: false,
      };
      return saved;
    },
  } as unknown as Api;
  return {
    api,
    reports,
    change: (settings: DeviceSettingsSections) => {
      saved = {
        ...saved!,
        revision: saved!.revision + 1,
        settings: { ...saved!.settings, ...settings },
      };
    },
  };
}

function device(settings: DeviceSettingsSections) {
  let local = settings;
  return {
    get local() {
      return local;
    },
    store: {
      platform: "android_tv" as const,
      read: async () => local,
      apply: async (next: DeviceSettingsSections) => {
        local = { ...local, ...next };
      },
    },
    edit: (next: DeviceSettingsSections) => {
      local = { ...local, ...next };
    },
  };
}

test("playback and ambient settings round-trip between client and server shapes", () => {
  const local = playback(0);
  assert.deepEqual(localPlayback(devicePlayback(local)), local);
  const ambient = {
    enabled: true,
    mode: "screen" as const,
    brightness: 60,
    smoothingMs: 120,
    blackBars: false,
    controllers: [
      {
        id: "a",
        name: "Strip",
        host: "10.0.0.2",
        ledCount: 60,
        rgbw: true,
        segments: [],
      },
    ],
  };
  assert.deepEqual(localAmbient(deviceAmbient(ambient)), ambient);
  assert.equal(deviceAmbient(ambient).controllers[0]!.led_count, 60);
});

test("a new device reports every local section once", async () => {
  const remote = server(null);
  const tv = device({
    playback: devicePlayback(playback(30)),
    updates: { automatic: true },
  });
  const sync = new DeviceSettingsSync(remote.api, tv.store);
  await sync.sync();
  await sync.sync();
  assert.equal(remote.reports.length, 1);
  assert.deepEqual(Object.keys(remote.reports[0]!).sort(), ["playback", "updates"]);
});

test("remote changes replace local values and local edits are reported", async () => {
  const remote = server(null);
  const tv = device({ playback: devicePlayback(playback(30)) });
  const sync = new DeviceSettingsSync(remote.api, tv.store);
  await sync.sync();
  remote.change({ playback: devicePlayback(playback(0)) });
  await sync.sync();
  assert.equal(tv.local.playback!.buffer_behind, 0);
  assert.equal(remote.reports.length, 1);
  tv.edit({ playback: devicePlayback(playback(60)) });
  await sync.sync();
  assert.equal(remote.reports.at(-1)!.playback!.buffer_behind, 60);
});

test("buffering reported by the server reaches the device without a settings change", async () => {
  const saved: DeviceSettings = {
    platform: "android_tv",
    revision: 2,
    settings: { playback: devicePlayback(playback(30)) },
    buffer_limited: false,
  };
  const remote = server(saved);
  const tv = device({ playback: devicePlayback(playback(30)) });
  const sync = new DeviceSettingsSync(remote.api, tv.store);
  const states: boolean[] = [];
  sync.subscribe((state) => states.push(state.bufferLimited));
  await sync.sync();
  saved.buffer_limited = true;
  await sync.sync();
  assert.equal(sync.current?.bufferLimited, true);
  assert.deepEqual(states, [false, true]);
  assert.equal(remote.reports.length, 0);
});

test("unapproved edits on a shared device are reverted to the saved settings", async () => {
  const saved: DeviceSettings = {
    platform: "android_tv",
    revision: 4,
    settings: { playback: devicePlayback(playback(0)) },
    buffer_limited: false,
  };
  const remote = server(saved, true);
  const tv = device({ playback: devicePlayback(playback(0)) });
  const sync = new DeviceSettingsSync(remote.api, tv.store);
  await sync.sync();
  tv.edit({ playback: devicePlayback(playback(120)) });
  await sync.sync();
  assert.equal(tv.local.playback!.buffer_behind, 0);
});
