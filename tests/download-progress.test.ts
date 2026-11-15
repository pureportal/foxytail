import assert from "node:assert/strict";
import test from "node:test";
import type { Download } from "@foxytail/contracts";
import {
  downloadDetails,
  downloadSpeed,
  downloadsRemaining,
  downloadTone,
  formatRemaining,
  requestScopeLabel,
  formatSpeed,
} from "../packages/features/src/acquisition-status.ts";

const download = (values: Partial<Download>): Download => ({
  acquisition_id: "acquisition",
  download_id: "download",
  request_id: "request",
  title: "Title",
  status: "Downloading",
  stale: false,
  ...values,
});

test("active downloads show transferred size, speed and time left", () => {
  assert.deepEqual(
    downloadDetails(
      download({ size: 7_400_000_000, downloaded: 3_150_000_000, speed: 31_200_000 }),
    ),
    ["3.1 GB of 7.4 GB", "31.2 MB/s", "2 min left"],
  );
  assert.deepEqual(downloadDetails(download({ status: "Completed", size: 18_000_000_000 })), [
    "18 GB",
  ]);
  assert.deepEqual(downloadDetails(download({ stale: true, size: 1_000_000_000 })), []);
});

test("speeds and remaining times are rounded for display", () => {
  assert.equal(formatSpeed(null), null);
  assert.equal(formatSpeed(500), null);
  assert.equal(formatSpeed(850_000), "850 KB/s");
  assert.equal(formatSpeed(112_400_000), "112 MB/s");
  assert.equal(formatRemaining(30), "under a minute");
  assert.equal(formatRemaining(4_800), "1 h 20 min");
  assert.equal(formatRemaining(Number.POSITIVE_INFINITY), null);
  assert.equal(
    downloadSpeed([download({ speed: 10_000_000 }), download({ speed: 2_500_000 })]),
    "12.5 MB/s",
  );
});

test("download tones separate progress, waiting, finished and broken states", () => {
  assert.equal(downloadTone(download({})), "active");
  assert.equal(downloadTone(download({ status: "Paused" })), "paused");
  assert.equal(downloadTone(download({ status: "Queued" })), "waiting");
  assert.equal(downloadTone(download({ status: "Extracting" })), "processing");
  assert.equal(downloadTone(download({ status: "Failed" })), "failed");
  assert.equal(downloadTone(download({ stale: true })), "stale");
  assert.equal(downloadTone(download({ status: "Completed", import_state: "imported" })), "done");
  assert.equal(
    downloadTone(download({ status: "Completed", import_state: "importing" })),
    "processing",
  );
  assert.equal(
    downloadTone(download({ status: "Completed", import_state: "needs_attention" })),
    "failed",
  );
});

test("request scopes name the season or episode being downloaded", () => {
  assert.equal(requestScopeLabel({ type: "title" }), null);
  assert.equal(requestScopeLabel({ type: "season", season: 2 }), "Season 2");
  assert.equal(requestScopeLabel({ type: "season", season: 0 }), "Specials");
  assert.equal(
    requestScopeLabel({ type: "episode", season: 3, episode: 4 }),
    "Season 3 · Episode 4",
  );
  assert.equal(requestScopeLabel({ type: "absolute_episode", episode: 1071 }), "Episode 1071");
});

test("queue time left combines every active download", () => {
  assert.equal(
    downloadsRemaining([
      download({ size: 600_000_000, downloaded: 0, speed: 1_000_000 }),
      download({ size: 600_000_000, downloaded: 0, speed: 1_000_000 }),
      download({ size: 9_000_000_000, downloaded: 0, speed: 5_000_000, stale: true }),
      download({ status: "Paused", size: 9_000_000_000, downloaded: 0 }),
    ]),
    "10 min",
  );
  assert.equal(downloadsRemaining([download({ status: "Queued", size: 10 })]), null);
});
